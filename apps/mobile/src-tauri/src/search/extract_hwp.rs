use crate::search::types::{BlockLocator, ExtractOutcome, ExtractedBlock, SkipReason};
use quick_xml::Reader;
use quick_xml::events::Event;
use std::fs::File;
use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

const OLE2_MAGIC: &[u8; 8] = &[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ZIP_MAGIC: &[u8; 2] = &[0x50, 0x4b];
const HWP3_SIGNATURE: &[u8] = b"HWP Document File";

/// HWP 5 tag IDs (`HWPTAG_BEGIN = 16`).
const HWPTAG_PARA_HEADER: u16 = 66;
const HWPTAG_PARA_TEXT: u16 = 67;

/// Maximum uncompressed size allowed for small HWPX metadata files (`manifest.xml`, `settings.xml`).
const MAX_HWPX_META_BYTES: u64 = 16 * 1024 * 1024;
/// Safety cap on a single HWP 5 `HWPTAG_PARA_TEXT` record body (16 MiB).
const MAX_HWP5_PARA_TEXT_BYTES: u64 = 16 * 1024 * 1024;
/// Safety cap on total decompressed bytes streamed from one HWP 5 section (guard against deflate bombs).
const MAX_HWP5_SECTION_STREAM_BYTES: u64 = 512 * 1024 * 1024;

/// Extracts structured paragraph blocks from an `.hwp` or `.hwpx` file on disk.
/// Never loads `/BinData/*` images and never boots `rhwp` WASM.
pub fn extract_hwp_or_hwpx(
    path: &Path,
    is_hwpx_ext: bool,
    cancelled: &AtomicBool,
) -> Result<ExtractOutcome, ()> {
    if cancelled.load(Ordering::Acquire) {
        return Err(());
    }
    let mut header = [0u8; 32];
    let head_len = {
        let Ok(mut f) = File::open(path) else {
            return Ok(ExtractOutcome::Skipped(SkipReason::ReadError));
        };
        f.read(&mut header).unwrap_or(0)
    };
    let head = &header[..head_len];

    if head.len() >= 2 && &head[..2] == ZIP_MAGIC {
        return extract_hwpx_file(path, cancelled);
    }
    if is_hwpx_ext {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    }
    if head.starts_with(HWP3_SIGNATURE) {
        return Ok(ExtractOutcome::Skipped(SkipReason::Unsupported));
    }
    if head.len() < OLE2_MAGIC.len() || &head[..OLE2_MAGIC.len()] != OLE2_MAGIC {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    }

    extract_hwp5_file(path, cancelled)
}

/// Decodes a single HWP 5 `HWPTAG_PARA_TEXT` record body (UTF-16LE with inline/extended controls)
/// into plain text.
pub fn decode_hwp5_para_text(body: &[u8]) -> String {
    let mut out = String::new();
    let mut u16_buf: Vec<u16> = Vec::new();
    let count = body.len() / 2;
    let mut i = 0usize;

    let flush_utf16 = |buf: &mut Vec<u16>, dst: &mut String| {
        if buf.is_empty() {
            return;
        }
        for decoded in char::decode_utf16(buf.drain(..)) {
            if let Ok(ch) = decoded {
                dst.push(ch);
            }
        }
    };

    while i < count {
        let code = u16::from_le_bytes([body[i * 2], body[i * 2 + 1]]);
        match code {
            // Unusable char control (1 code unit).
            0 => {
                i += 1;
            }
            // Extended controls (8 code units = 16 bytes total).
            1 | 2 | 3 | 11 | 12 | 14 | 15 | 16 | 17 | 18 | 21 | 22 | 23 => {
                flush_utf16(&mut u16_buf, &mut out);
                i = (i + 8).min(count);
            }
            // Inline controls (8 code units = 16 bytes total); 9 is TAB.
            4 | 5 | 6 | 7 | 8 | 9 | 19 | 20 => {
                flush_utf16(&mut u16_buf, &mut out);
                if code == 9 {
                    out.push('\t');
                }
                i = (i + 8).min(count);
            }
            // Line break (1 code unit).
            10 => {
                flush_utf16(&mut u16_buf, &mut out);
                out.push('\n');
                i += 1;
            }
            // Paragraph break (1 code unit).
            13 => {
                flush_utf16(&mut u16_buf, &mut out);
                i += 1;
            }
            // Hyphen (1 code unit).
            24 => {
                flush_utf16(&mut u16_buf, &mut out);
                out.push('-');
                i += 1;
            }
            // Reserved 1-word controls.
            25..=29 => {
                i += 1;
            }
            // Non-breaking space / fixed-width space (1 code unit).
            30 | 31 => {
                flush_utf16(&mut u16_buf, &mut out);
                out.push(' ');
                i += 1;
            }
            // Regular UTF-16 code unit (BMP or surrogate pair).
            _ => {
                u16_buf.push(code);
                i += 1;
            }
        }
    }
    flush_utf16(&mut u16_buf, &mut out);
    out
}

/// Extracts structured blocks from raw HWP 5 bytes (pure Rust via `cfb` + `flate2` + `hwp5-wasm`).
pub fn extract_hwp5_bytes(bytes: &[u8], cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    if cancelled.load(Ordering::Acquire) {
        return Err(());
    }
    let info = hwp5_wasm::inspect_hwp5_inner(bytes);
    if !info.valid {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    }
    if info.encrypted {
        return Ok(ExtractOutcome::Skipped(SkipReason::Encrypted));
    }
    if info.distribution {
        return Ok(ExtractOutcome::Skipped(SkipReason::Distribution));
    }

    let mut blocks = Vec::new();
    for sec in 0..info.sections {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let path = format!("/BodyText/Section{sec}");
        let Some(stream) = hwp5_wasm::read_stream_inner(bytes, &path, info.compressed) else {
            continue;
        };
        let Some(records) = hwp5_wasm::parse_records_inner(&stream) else {
            continue;
        };

        let mut top_para: usize = 0;
        let mut saw_any_top_para = false;
        let mut in_nested_para = false;

        for rec in &records {
            if cancelled.load(Ordering::Acquire) {
                return Err(());
            }
            if rec.tag == HWPTAG_PARA_HEADER {
                if rec.level == 0 {
                    if saw_any_top_para {
                        top_para += 1;
                    } else {
                        saw_any_top_para = true;
                    }
                    in_nested_para = false;
                } else {
                    in_nested_para = true;
                }
            } else if rec.tag == HWPTAG_PARA_TEXT {
                let body = &stream[rec.body..rec.end];
                let text = decode_hwp5_para_text(body);
                if !text.trim().is_empty() {
                    blocks.push(ExtractedBlock {
                        text,
                        locator: BlockLocator::Hwp {
                            section: sec,
                            para: top_para,
                            path: Vec::new(),
                            in_nested: in_nested_para,
                        },
                    });
                }
            }
        }
    }
    Ok(ExtractOutcome::Ok(blocks))
}

/// Streams HWP 5 records incrementally from `reader` (deflated or raw) so large sections never
/// inflate into a single unbounded buffer in RAM.
fn stream_hwp5_section_records<R: Read>(
    reader: &mut R,
    sec: usize,
    cancelled: &AtomicBool,
    blocks: &mut Vec<ExtractedBlock>,
) -> Result<Result<(), SkipReason>, ()> {
    let mut limited = reader.take(MAX_HWP5_SECTION_STREAM_BYTES + 1);
    let mut top_para: usize = 0;
    let mut saw_any_top_para = false;
    let mut in_nested_para = false;
    let mut para_buf: Vec<u8> = Vec::new();
    let mut header_buf = [0u8; 4];

    loop {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        // Read 4-byte record header (clean EOF only at record boundary).
        let mut got = 0usize;
        while got < 4 {
            match limited.read(&mut header_buf[got..]) {
                Ok(0) => {
                    if got == 0 {
                        return Ok(Ok(()));
                    }
                    return Ok(Err(SkipReason::Corrupt));
                }
                Ok(n) => got += n,
                Err(_) => return Ok(Err(SkipReason::Corrupt)),
            }
        }
        if limited.limit() == 0 {
            return Ok(Err(SkipReason::TooLarge));
        }
        let word = u32::from_le_bytes(header_buf);
        let tag = (word & 0x3ff) as u16;
        let level = ((word >> 10) & 0x3ff) as u16;
        let mut size = (word >> 20) as u64;
        if size == 0xfff {
            let mut ext_buf = [0u8; 4];
            if limited.read_exact(&mut ext_buf).is_err() {
                return Ok(Err(SkipReason::Corrupt));
            }
            size = u32::from_le_bytes(ext_buf) as u64;
        }
        if size > limited.limit() {
            return Ok(Err(SkipReason::TooLarge));
        }

        if tag == HWPTAG_PARA_HEADER {
            if level == 0 {
                if saw_any_top_para {
                    top_para += 1;
                } else {
                    saw_any_top_para = true;
                }
                in_nested_para = false;
            } else {
                in_nested_para = true;
            }
            if size > 0 {
                let mut skip = limited.by_ref().take(size);
                if std::io::copy(&mut skip, &mut std::io::sink()).is_err() || skip.limit() > 0 {
                    return Ok(Err(SkipReason::Corrupt));
                }
            }
        } else if tag == HWPTAG_PARA_TEXT {
            if size > MAX_HWP5_PARA_TEXT_BYTES {
                return Ok(Err(SkipReason::TooLarge));
            }
            para_buf.clear();
            para_buf.resize(size as usize, 0);
            if limited.read_exact(&mut para_buf).is_err() {
                return Ok(Err(SkipReason::Corrupt));
            }
            let text = decode_hwp5_para_text(&para_buf);
            if !text.trim().is_empty() {
                blocks.push(ExtractedBlock {
                    text,
                    locator: BlockLocator::Hwp {
                        section: sec,
                        para: top_para,
                        path: Vec::new(),
                        in_nested: in_nested_para,
                    },
                });
            }
        } else if size > 0 {
            let mut skip = limited.by_ref().take(size);
            if std::io::copy(&mut skip, &mut std::io::sink()).is_err() || skip.limit() > 0 {
                return Ok(Err(SkipReason::Corrupt));
            }
        }
    }
}

fn extract_hwp5_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    // Open OLE2 directly from disk via `cfb::CompoundFile<File>` so large embedded `/BinData/*`
    // streams are never read into RAM!
    let Ok(file) = File::open(path) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::ReadError));
    };
    let Ok(mut comp) = cfb::CompoundFile::open(BufReader::new(file)) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    };

    let header_path = resolve_cfb_stream(&comp, "/FileHeader");
    let Some(header_path) = header_path else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    };
    let Some(header) = read_cfb_stream(&mut comp, &header_path) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    };
    if header.len() < hwp5_wasm::FILE_HEADER_MIN_LEN || !header.starts_with(hwp5_wasm::SIGNATURE) {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    }
    let flags = u32::from_le_bytes([
        header[hwp5_wasm::FILE_HEADER_FLAGS_OFFSET],
        header[hwp5_wasm::FILE_HEADER_FLAGS_OFFSET + 1],
        header[hwp5_wasm::FILE_HEADER_FLAGS_OFFSET + 2],
        header[hwp5_wasm::FILE_HEADER_FLAGS_OFFSET + 3],
    ]);
    if (flags & hwp5_wasm::FLAG_ENCRYPTED) != 0 {
        return Ok(ExtractOutcome::Skipped(SkipReason::Encrypted));
    }
    if (flags & hwp5_wasm::FLAG_DISTRIBUTION) != 0 {
        return Ok(ExtractOutcome::Skipped(SkipReason::Distribution));
    }
    let compressed = (flags & hwp5_wasm::FLAG_COMPRESSED) != 0;

    let mut sections = Vec::new();
    for idx in 0..hwp5_wasm::MAX_SECTIONS {
        let candidate = format!("/BodyText/Section{idx}");
        let Some(canon) = resolve_cfb_stream(&comp, &candidate) else {
            break;
        };
        sections.push((idx, canon));
    }

    let mut blocks = Vec::new();
    for (sec, stream_path) in sections {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let Ok(stream) = comp.open_stream(&stream_path) else {
            return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
        };
        let sec_res = if compressed {
            let mut dec = flate2::read::DeflateDecoder::new(BufReader::new(stream));
            stream_hwp5_section_records(&mut dec, sec, cancelled, &mut blocks)?
        } else {
            let mut raw = BufReader::new(stream);
            stream_hwp5_section_records(&mut raw, sec, cancelled, &mut blocks)?
        };
        if let Err(reason) = sec_res {
            return Ok(ExtractOutcome::Skipped(reason));
        }
    }

    Ok(ExtractOutcome::Ok(blocks))
}

fn resolve_cfb_stream<F: Read + std::io::Seek>(
    comp: &cfb::CompoundFile<F>,
    requested: &str,
) -> Option<String> {
    if comp.is_stream(requested) {
        return Some(requested.to_string());
    }
    let needle = requested.to_ascii_lowercase();
    for entry in comp.walk() {
        if !entry.is_stream() {
            continue;
        }
        if let Some(raw) = entry.path().to_str() {
            let norm = raw.replace('\\', "/");
            let norm = if norm.starts_with('/') {
                norm
            } else {
                format!("/{norm}")
            };
            if norm.to_ascii_lowercase() == needle {
                return Some(norm);
            }
        }
    }
    None
}

fn read_cfb_stream<F: Read + std::io::Seek>(
    comp: &mut cfb::CompoundFile<F>,
    path: &str,
) -> Option<Vec<u8>> {
    let mut stream = comp.open_stream(path).ok()?;
    let mut buf = Vec::new();
    stream.read_to_end(&mut buf).ok()?;
    Some(buf)
}

fn safe_read_zip_meta<R: Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    name: &str,
) -> Result<String, SkipReason> {
    let entry = archive.by_name(name).map_err(|_| SkipReason::Corrupt)?;
    let mut limited = entry.take(MAX_HWPX_META_BYTES + 1);
    let mut bytes = Vec::new();
    limited
        .read_to_end(&mut bytes)
        .map_err(|_| SkipReason::Corrupt)?;
    if bytes.len() as u64 > MAX_HWPX_META_BYTES {
        return Err(SkipReason::TooLarge);
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn local_xml_name(raw: &[u8]) -> &[u8] {
    match raw.iter().rposition(|&b| b == b':') {
        Some(pos) => &raw[pos + 1..],
        None => raw,
    }
}

fn parse_hwpx_section_number(name: &str) -> Option<usize> {
    let lower = name.to_ascii_lowercase();
    let rest = lower.strip_prefix("contents/section")?;
    let digits = rest.strip_suffix(".xml")?;
    digits.parse::<usize>().ok()
}

pub fn extract_hwpx_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    let Ok(file) = File::open(path) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::ReadError));
    };
    let Ok(mut archive) = zip::ZipArchive::new(BufReader::new(file)) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    };

    let mut manifest_name: Option<String> = None;
    let mut settings_names: Vec<String> = Vec::new();
    let mut section_names: Vec<(usize, String)> = Vec::new();

    for idx in 0..archive.len() {
        let Ok(entry) = archive.by_index(idx) else {
            continue;
        };
        let name = entry.name().to_string();
        if name.contains("..") || name.starts_with('/') || name.contains('\\') {
            return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
        }
        if name.eq_ignore_ascii_case("META-INF/manifest.xml") {
            manifest_name = Some(name);
        } else if name.eq_ignore_ascii_case("settings.xml")
            || name.eq_ignore_ascii_case("Contents/header.xml")
        {
            settings_names.push(name);
        } else if let Some(sec_num) = parse_hwpx_section_number(&name) {
            section_names.push((sec_num, name));
        }
    }

    if let Some(m) = manifest_name {
        let xml = match safe_read_zip_meta(&mut archive, &m) {
            Ok(x) => x,
            Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
        };
        if xml.contains("encryption-data") || xml.contains("odf:encryption-data") {
            return Ok(ExtractOutcome::Skipped(SkipReason::Encrypted));
        }
    }
    for s in settings_names {
        let xml = match safe_read_zip_meta(&mut archive, &s) {
            Ok(x) => x,
            Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
        };
        if xml.contains("distribute=\"1\"") || xml.contains("distribution=\"true\"") {
            return Ok(ExtractOutcome::Skipped(SkipReason::Distribution));
        }
    }

    section_names.sort_by_key(|(num, _)| *num);
    if section_names.is_empty() {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    }

    let mut blocks = Vec::new();
    for (sec_idx, (_num, entry_name)) in section_names.into_iter().enumerate() {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let Ok(entry) = archive.by_name(&entry_name) else {
            return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
        };
        let mut reader = BufReader::new(entry);
        extract_hwpx_section_reader(&mut reader, sec_idx, cancelled, &mut blocks)?;
    }

    Ok(ExtractOutcome::Ok(blocks))
}

fn is_hwpx_nested_container(local: &[u8]) -> bool {
    matches!(
        local,
        b"tbl" | b"tc" | b"subList" | b"footNote" | b"endNote" | b"header" | b"footer"
    )
}

fn extract_hwpx_section_reader<R: BufRead>(
    input: R,
    sec_idx: usize,
    cancelled: &AtomicBool,
    out: &mut Vec<ExtractedBlock>,
) -> Result<(), ()> {
    let mut reader = Reader::from_reader(input);
    reader.config_mut().trim_text(false);
    reader.config_mut().check_end_names = false;

    let mut buf = Vec::with_capacity(4096);
    let mut p_stack: Vec<String> = Vec::new();
    let mut top_para_idx: usize = 0;
    let mut nested_depth: usize = 0;
    let mut in_text = false;

    loop {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        buf.clear();
        match reader.read_event_into(&mut buf) {
            Ok(Event::Eof) => break,
            Ok(Event::Start(e)) => {
                let qname = e.name();
                let local = local_xml_name(qname.as_ref());
                if is_hwpx_nested_container(local) {
                    // Flush any text accumulated in the outer paragraph BEFORE entering a nested
                    // table/subList so emitted blocks preserve strict document reading order.
                    if nested_depth == 0
                        && let Some(outer) = p_stack.last_mut()
                        && !outer.trim().is_empty()
                    {
                        out.push(ExtractedBlock {
                            text: std::mem::take(outer),
                            locator: BlockLocator::Hwp {
                                section: sec_idx,
                                para: top_para_idx,
                                path: Vec::new(),
                                in_nested: false,
                            },
                        });
                    }
                    nested_depth += 1;
                }
                match local {
                    b"p" => {
                        p_stack.push(String::new());
                    }
                    b"t" => {
                        in_text = true;
                    }
                    b"tab" => {
                        if let Some(cur) = p_stack.last_mut() {
                            cur.push('\t');
                        }
                    }
                    b"lineBreak" => {
                        if let Some(cur) = p_stack.last_mut() {
                            cur.push('\n');
                        }
                    }
                    b"fwSpace" | b"nbSpace" => {
                        if let Some(cur) = p_stack.last_mut() {
                            cur.push(' ');
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Empty(e)) => match local_xml_name(e.name().as_ref()) {
                b"p" => {
                    if p_stack.is_empty() && nested_depth == 0 {
                        top_para_idx += 1;
                    }
                }
                b"tab" => {
                    if let Some(cur) = p_stack.last_mut() {
                        cur.push('\t');
                    }
                }
                b"lineBreak" => {
                    if let Some(cur) = p_stack.last_mut() {
                        cur.push('\n');
                    }
                }
                b"fwSpace" | b"nbSpace" => {
                    if let Some(cur) = p_stack.last_mut() {
                        cur.push(' ');
                    }
                }
                _ => {}
            },
            Ok(Event::Text(e)) => {
                if in_text
                    && let Some(cur) = p_stack.last_mut()
                    && let Ok(txt) = e.unescape()
                {
                    cur.push_str(&txt);
                }
            }
            Ok(Event::CData(e)) => {
                if in_text && let Some(cur) = p_stack.last_mut() {
                    cur.push_str(&String::from_utf8_lossy(e.as_ref()));
                }
            }
            Ok(Event::End(e)) => {
                let qname = e.name();
                let local = local_xml_name(qname.as_ref());
                if is_hwpx_nested_container(local) {
                    nested_depth = nested_depth.saturating_sub(1);
                }
                match local {
                    b"t" => {
                        in_text = false;
                    }
                    b"p" => {
                        if let Some(text) = p_stack.pop() {
                            let is_top = p_stack.is_empty() && nested_depth == 0;
                            let anchor_para = top_para_idx;
                            if !text.trim().is_empty() {
                                out.push(ExtractedBlock {
                                    text,
                                    locator: BlockLocator::Hwp {
                                        section: sec_idx,
                                        para: anchor_para,
                                        path: Vec::new(),
                                        in_nested: !is_top,
                                    },
                                });
                            }
                            if is_top {
                                top_para_idx += 1;
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(_) => {}
            Err(_) => break,
        }
    }
    Ok(())
}
