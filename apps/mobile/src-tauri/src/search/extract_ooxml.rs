use crate::search::extract_text::{decode_smart_text, extract_html_blocks};
use crate::search::types::{BlockLocator, ExtractOutcome, ExtractedBlock, SkipReason};
use quick_xml::Reader;
use quick_xml::events::{BytesStart, Event};
use serde_json::Value;
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

const ZIP_MAGIC: &[u8; 2] = &[0x50, 0x4b];
const OLE2_MAGIC: &[u8; 4] = &[0xd0, 0xcf, 0x11, 0xe0];
// UTF-16LE "EncryptedPackage" inside OLE2 encrypted OOXML containers.
const ENCRYPTED_PACKAGE_UTF16LE: &[u8] = &[
    b'E', 0, b'n', 0, b'c', 0, b'r', 0, b'y', 0, b'p', 0, b't', 0, b'e', 0, b'd', 0, b'P', 0, b'a',
    0, b'c', 0, b'k', 0, b'a', 0, b'g', 0, b'e', 0,
];

/// Safety cap for non-streamed metadata/chapter/JSON entries (EPUB chapters, XMind JSON, rels).
/// Large XML content parts (DOCX, XLSX worksheets/sharedStrings, PPTX) are streamed directly
/// from the ZIP reader without buffering the full uncompressed XML in memory.
const MAX_ZIP_BUFFERED_BYTES: u64 = 64 * 1024 * 1024;
/// Hard ceiling on total decompressed bytes streamed from a single XML part (true zip-bomb guard).
const MAX_XML_STREAM_BYTES: u64 = 1024 * 1024 * 1024;

const IDPF_FONT_OBFUSCATION: &str = "http://www.idpf.org/2008/embedding";
const ADOBE_FONT_OBFUSCATION: &str = "http://ns.adobe.com/pdf/enc#RC";

fn file_contains_needle(file: &mut File, needle: &[u8], cancelled: &AtomicBool) -> Result<bool, ()> {
    if file.seek(SeekFrom::Start(0)).is_err() {
        return Ok(false);
    }
    let mut buf = vec![0u8; 64 * 1024];
    let overlap = needle.len().saturating_sub(1);
    let mut carry = Vec::with_capacity(overlap);
    loop {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let n = match file.read(&mut buf) {
            Ok(0) => return Ok(false),
            Ok(n) => n,
            Err(_) => return Ok(false),
        };
        let mut combined = Vec::with_capacity(carry.len() + n);
        combined.extend_from_slice(&carry);
        combined.extend_from_slice(&buf[..n]);
        if combined.windows(needle.len()).any(|w| w == needle) {
            return Ok(true);
        }
        carry.clear();
        if combined.len() >= overlap {
            carry.extend_from_slice(&combined[combined.len() - overlap..]);
        } else {
            carry.extend_from_slice(&combined);
        }
    }
}

fn open_verified_zip(
    path: &Path,
    check_ooxml_encrypted: bool,
    cancelled: &AtomicBool,
) -> Result<Result<zip::ZipArchive<BufReader<File>>, SkipReason>, ()> {
    if cancelled.load(Ordering::Acquire) {
        return Err(());
    }
    let Ok(mut file) = File::open(path) else {
        return Ok(Err(SkipReason::ReadError));
    };
    let mut header = [0u8; 8];
    let n = file.read(&mut header).unwrap_or(0);
    if n >= 2 && &header[..2] == ZIP_MAGIC {
        let _ = file.seek(SeekFrom::Start(0));
        let Ok(mut archive) = zip::ZipArchive::new(BufReader::new(file)) else {
            return Ok(Err(SkipReason::Corrupt));
        };
        for i in 0..archive.len() {
            let Ok(entry) = archive.by_index_raw(i) else {
                return Ok(Err(SkipReason::Corrupt));
            };
            let name = entry.name();
            if name.contains("..") || name.starts_with('/') || name.contains('\\') {
                return Ok(Err(SkipReason::Corrupt));
            }
        }
        return Ok(Ok(archive));
    }
    if check_ooxml_encrypted && n >= 4 && &header[..4] == OLE2_MAGIC {
        if file_contains_needle(&mut file, ENCRYPTED_PACKAGE_UTF16LE, cancelled)? {
            return Ok(Err(SkipReason::Encrypted));
        }
    }
    Ok(Err(SkipReason::Corrupt))
}

fn find_entry_ci<R: Read + Seek>(archive: &mut zip::ZipArchive<R>, target: &str) -> Option<String> {
    if archive.by_name(target).is_ok() {
        return Some(target.to_string());
    }
    let needle = target.to_ascii_lowercase();
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index_raw(i) {
            if entry.name().to_ascii_lowercase() == needle {
                return Some(entry.name().to_string());
            }
        }
    }
    None
}

fn read_zip_bytes_safe<R: Read + Seek>(
    archive: &mut zip::ZipArchive<R>,
    name: &str,
) -> Result<Vec<u8>, SkipReason> {
    let entry = archive.by_name(name).map_err(|_| SkipReason::Corrupt)?;
    let mut bytes = Vec::new();
    entry
        .take(MAX_ZIP_BUFFERED_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| SkipReason::Corrupt)?;
    if bytes.len() as u64 > MAX_ZIP_BUFFERED_BYTES {
        return Err(SkipReason::TooLarge);
    }
    Ok(bytes)
}

fn read_zip_string_safe<R: Read + Seek>(
    archive: &mut zip::ZipArchive<R>,
    name: &str,
) -> Result<String, SkipReason> {
    let bytes = read_zip_bytes_safe(archive, name)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn local_name(raw: &[u8]) -> &[u8] {
    match raw.iter().rposition(|&b| b == b':') {
        Some(pos) => &raw[pos + 1..],
        None => raw,
    }
}

fn attr_value(e: &BytesStart<'_>, target_local: &[u8]) -> Option<String> {
    for attr in e.attributes().flatten() {
        if local_name(attr.key.as_ref()) == target_local {
            return attr.unescape_value().ok().map(|s| s.into_owned());
        }
    }
    None
}

fn resolve_zip_rel(base_part: &str, target: &str) -> String {
    let cleaned = target.replace('\\', "/");
    if cleaned.contains("://") {
        return String::new();
    }
    let mut stack: Vec<&str> = Vec::new();
    if !cleaned.starts_with('/') {
        let dir = match base_part.rfind('/') {
            Some(pos) => &base_part[..pos],
            None => "",
        };
        for seg in dir.split('/').filter(|s| !s.is_empty()) {
            stack.push(seg);
        }
    }
    for seg in cleaned.trim_start_matches('/').split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                stack.pop();
            }
            other => stack.push(other),
        }
    }
    stack.join("/")
}

fn parse_rels(xml: &str) -> Vec<(String, String, String)> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().check_end_names = false;
    let mut out = Vec::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) => {
                if local_name(e.name().as_ref()) == b"Relationship" {
                    let id = attr_value(&e, b"Id").unwrap_or_default();
                    let rel_type = attr_value(&e, b"Type").unwrap_or_default();
                    let target = attr_value(&e, b"Target").unwrap_or_default();
                    let mode = attr_value(&e, b"TargetMode").unwrap_or_default();
                    if !mode.eq_ignore_ascii_case("External") && !target.is_empty() {
                        out.push((id, rel_type, target));
                    }
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    out
}

fn rels_path_for(part: &str) -> String {
    match part.rfind('/') {
        Some(pos) => format!("{}/_rels/{}.rels", &part[..pos], &part[pos + 1..]),
        None => format!("_rels/{part}.rels"),
    }
}

// ============================================================================
// DOCX
// ============================================================================

fn is_docx_skip_tag(name: &str) -> bool {
    matches!(
        name,
        "mc:Fallback"
            | "w:del"
            | "w:moveFrom"
            | "w:instrText"
            | "w:delInstrText"
            | "w:delText"
            | "w:rt"
            | "w:rPrChange"
            | "w:pPrChange"
            | "w:tblPr"
            | "w:tblGrid"
            | "w:trPr"
            | "w:tcPr"
            | "w:sectPr"
    )
}

fn extract_docx_reader<R: BufRead>(
    input: R,
    cancelled: &AtomicBool,
    block_index: &mut usize,
    out: &mut Vec<ExtractedBlock>,
) -> Result<(), ()> {
    let mut reader = Reader::from_reader(input);
    reader.config_mut().trim_text(false);
    reader.config_mut().check_end_names = false;

    let mut buf = Vec::with_capacity(4096);
    let mut depth = 0usize;
    let mut skip_depth: Option<usize> = None;
    let mut p_stack: Vec<String> = Vec::new();
    let mut in_text = false;
    let mut run_hidden = false;

    loop {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        buf.clear();
        match reader.read_event_into(&mut buf) {
            Ok(Event::Eof) => break,
            Ok(Event::Start(e)) => {
                let full = String::from_utf8_lossy(e.name().as_ref()).into_owned();
                depth += 1;
                if skip_depth.is_some() {
                    continue;
                }
                if is_docx_skip_tag(&full) {
                    skip_depth = Some(depth);
                    continue;
                }
                match local_name(e.name().as_ref()) {
                    b"p" => p_stack.push(String::new()),
                    b"r" => run_hidden = false,
                    b"vanish" => {
                        let val = attr_value(&e, b"val");
                        if !matches!(val.as_deref(), Some("0" | "false" | "off")) {
                            run_hidden = true;
                        }
                    }
                    b"t" => in_text = true,
                    b"tab" | b"ptab" => {
                        if !run_hidden && let Some(p) = p_stack.last_mut() {
                            p.push('\t');
                        }
                    }
                    b"br" | b"cr" => {
                        if !run_hidden && let Some(p) = p_stack.last_mut() {
                            p.push('\n');
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Empty(e)) => {
                if skip_depth.is_some() {
                    continue;
                }
                match local_name(e.name().as_ref()) {
                    b"vanish" => {
                        let val = attr_value(&e, b"val");
                        if !matches!(val.as_deref(), Some("0" | "false" | "off")) {
                            run_hidden = true;
                        }
                    }
                    b"tab" | b"ptab" => {
                        if !run_hidden && let Some(p) = p_stack.last_mut() {
                            p.push('\t');
                        }
                    }
                    b"br" | b"cr" => {
                        if !run_hidden && let Some(p) = p_stack.last_mut() {
                            p.push('\n');
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Text(e)) => {
                if in_text && skip_depth.is_none() && !run_hidden {
                    if let Some(p) = p_stack.last_mut()
                        && let Ok(txt) = e.unescape()
                    {
                        p.push_str(&txt);
                    }
                }
            }
            Ok(Event::End(e)) => {
                if let Some(sd) = skip_depth {
                    depth = depth.saturating_sub(1);
                    if depth < sd {
                        skip_depth = None;
                    }
                    continue;
                }
                match local_name(e.name().as_ref()) {
                    b"t" => in_text = false,
                    b"p" => {
                        if let Some(text) = p_stack.pop() {
                            if !text.trim().is_empty() {
                                out.push(ExtractedBlock {
                                    text,
                                    locator: BlockLocator::Docx {
                                        block_index: *block_index,
                                    },
                                });
                                *block_index += 1;
                            }
                        }
                    }
                    _ => {}
                }
                depth = depth.saturating_sub(1);
            }
            Ok(_) => {}
            Err(_) => break,
        }
    }
    Ok(())
}

pub fn extract_docx_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    let mut archive = match open_verified_zip(path, true, cancelled)? {
        Ok(z) => z,
        Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
    };

    let mut doc_path = find_entry_ci(&mut archive, "word/document.xml");
    if doc_path.is_none()
        && let Some(rels_name) = find_entry_ci(&mut archive, "_rels/.rels")
        && let Ok(rels_xml) = read_zip_string_safe(&mut archive, &rels_name)
    {
        for (_, rel_type, target) in parse_rels(&rels_xml) {
            if rel_type.ends_with("/officeDocument") {
                let resolved = resolve_zip_rel("", &target);
                if let Some(actual) = find_entry_ci(&mut archive, &resolved) {
                    doc_path = Some(actual);
                    break;
                }
            }
        }
    }
    let Some(doc_path) = doc_path else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    };

    let mut parts = vec![doc_path.clone()];
    if let Some(rels_name) = find_entry_ci(&mut archive, &rels_path_for(&doc_path))
        && let Ok(rels_xml) = read_zip_string_safe(&mut archive, &rels_name)
    {
        for (_, rel_type, target) in parse_rels(&rels_xml) {
            if rel_type.ends_with("/header")
                || rel_type.ends_with("/footer")
                || rel_type.ends_with("/footnotes")
                || rel_type.ends_with("/endnotes")
                || rel_type.ends_with("/comments")
            {
                let resolved = resolve_zip_rel(&doc_path, &target);
                if let Some(actual) = find_entry_ci(&mut archive, &resolved)
                    && !parts.contains(&actual)
                {
                    parts.push(actual);
                }
            }
        }
    }

    let mut blocks = Vec::new();
    let mut block_index = 0usize;
    for part in parts {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let Ok(entry) = archive.by_name(&part) else {
            return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
        };
        let limited = entry.take(MAX_XML_STREAM_BYTES + 1);
        let mut reader = BufReader::new(limited);
        extract_docx_reader(&mut reader, cancelled, &mut block_index, &mut blocks)?;
        if reader.into_inner().limit() == 0 {
            return Ok(ExtractOutcome::Skipped(SkipReason::TooLarge));
        }
    }
    Ok(ExtractOutcome::Ok(blocks))
}

// ============================================================================
// XLSX / XLSM
// ============================================================================

fn parse_cell_ref(r: &str) -> Option<(usize, usize)> {
    let bytes = r.as_bytes();
    let mut i = 0;
    let mut col = 0usize;
    let mut letters = 0usize;
    while i < bytes.len() && bytes[i].is_ascii_alphabetic() {
        let up = bytes[i].to_ascii_uppercase();
        col = col.checked_mul(26)?.checked_add((up - b'A' + 1) as usize)?;
        letters += 1;
        i += 1;
    }
    if letters == 0 || i >= bytes.len() {
        return None;
    }
    let row_1 = r[i..].parse::<usize>().ok()?;
    if row_1 == 0 {
        return None;
    }
    Some((row_1 - 1, col - 1))
}

fn decode_xlsx_escapes(text: &str) -> String {
    if !text.contains("_x") {
        return text.to_owned();
    }
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < bytes.len() {
        if i + 7 <= bytes.len()
            && bytes[i] == b'_'
            && bytes[i + 1] == b'x'
            && bytes[i + 6] == b'_'
            && bytes[i + 2..i + 6].iter().all(|b| b.is_ascii_hexdigit())
            && let Ok(code) = u32::from_str_radix(&text[i + 2..i + 6], 16)
            && !(0xD800..=0xDFFF).contains(&code)
            && let Some(ch) = char::from_u32(code)
        {
            out.push(ch);
            i += 7;
            continue;
        }
        let ch = text[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn parse_shared_strings_reader<R: BufRead>(
    input: R,
    cancelled: &AtomicBool,
) -> Result<Vec<String>, ()> {
    let mut reader = Reader::from_reader(input);
    reader.config_mut().trim_text(false);
    reader.config_mut().check_end_names = false;
    let mut buf = Vec::with_capacity(4096);
    let mut strings = Vec::new();
    let mut in_si = false;
    let mut in_t = false;
    let mut in_rph = false;
    let mut cur = String::new();

    loop {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        buf.clear();
        match reader.read_event_into(&mut buf) {
            Ok(Event::Eof) => break,
            Ok(Event::Start(e)) => match local_name(e.name().as_ref()) {
                b"si" => {
                    in_si = true;
                    cur.clear();
                }
                b"rPh" => in_rph = true,
                b"t" if in_si && !in_rph => in_t = true,
                _ => {}
            },
            Ok(Event::Text(e)) => {
                if in_t && let Ok(txt) = e.unescape() {
                    cur.push_str(&txt);
                }
            }
            Ok(Event::End(e)) => match local_name(e.name().as_ref()) {
                b"t" => in_t = false,
                b"rPh" => in_rph = false,
                b"si" => {
                    in_si = false;
                    strings.push(decode_xlsx_escapes(&cur));
                    cur.clear();
                }
                _ => {}
            },
            Ok(_) => {}
            Err(_) => break,
        }
    }
    Ok(strings)
}

fn extract_xlsx_sheet_reader<R: BufRead>(
    input: R,
    sheet_index: usize,
    sheet_name: &str,
    shared_strings: &[String],
    cancelled: &AtomicBool,
    out: &mut Vec<ExtractedBlock>,
) -> Result<(), ()> {
    let mut reader = Reader::from_reader(input);
    reader.config_mut().trim_text(false);
    reader.config_mut().check_end_names = false;

    let mut buf = Vec::with_capacity(4096);
    let mut cur_row = 0usize;
    let mut next_col = 0usize;
    let mut cell_row = 0usize;
    let mut cell_col = 0usize;
    let mut cell_type = String::new();
    let mut in_cell = false;
    let mut in_v = false;
    let mut in_is = false;
    let mut in_t = false;
    let mut val_buf = String::new();

    loop {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        buf.clear();
        match reader.read_event_into(&mut buf) {
            Ok(Event::Eof) => break,
            Ok(Event::Start(e)) => match local_name(e.name().as_ref()) {
                b"row" => {
                    if let Some(r_str) = attr_value(&e, b"r")
                        && let Ok(r1) = r_str.parse::<usize>()
                        && r1 > 0
                    {
                        cur_row = r1 - 1;
                    }
                    next_col = 0;
                }
                b"c" => {
                    in_cell = true;
                    val_buf.clear();
                    cell_type = attr_value(&e, b"t").unwrap_or_default();
                    if let Some(r_str) = attr_value(&e, b"r")
                        && let Some((r, c)) = parse_cell_ref(&r_str)
                    {
                        cell_row = r;
                        cell_col = c;
                        next_col = c + 1;
                    } else {
                        cell_row = cur_row;
                        cell_col = next_col;
                        next_col += 1;
                    }
                }
                b"v" if in_cell => in_v = true,
                b"is" if in_cell => in_is = true,
                b"t" if in_cell && in_is => in_t = true,
                _ => {}
            },
            Ok(Event::Text(e)) => {
                if (in_v || in_t) && let Ok(txt) = e.unescape() {
                    val_buf.push_str(&txt);
                }
            }
            Ok(Event::End(e)) => match local_name(e.name().as_ref()) {
                b"v" => in_v = false,
                b"t" => in_t = false,
                b"is" => in_is = false,
                b"c" => {
                    in_cell = false;
                    let resolved = match cell_type.as_str() {
                        "s" => val_buf
                            .trim()
                            .parse::<usize>()
                            .ok()
                            .and_then(|idx| shared_strings.get(idx))
                            .cloned()
                            .unwrap_or_default(),
                        "b" => {
                            if val_buf.trim() == "1" {
                                "TRUE".to_owned()
                            } else {
                                "FALSE".to_owned()
                            }
                        }
                        "inlineStr" | "str" | "e" => decode_xlsx_escapes(&val_buf),
                        _ => val_buf.clone(),
                    };
                    if !resolved.trim().is_empty() {
                        out.push(ExtractedBlock {
                            text: resolved,
                            locator: BlockLocator::Sheet {
                                sheet_index,
                                sheet_name: sheet_name.to_string(),
                                row: cell_row,
                                col: cell_col,
                            },
                        });
                    }
                    val_buf.clear();
                }
                b"row" => {
                    cur_row += 1;
                }
                _ => {}
            },
            Ok(_) => {}
            Err(_) => break,
        }
    }
    Ok(())
}

pub fn extract_xlsx_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    let mut archive = match open_verified_zip(path, true, cancelled)? {
        Ok(z) => z,
        Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
    };

    let workbook_path = find_entry_ci(&mut archive, "xl/workbook.xml")
        .unwrap_or_else(|| "xl/workbook.xml".to_string());
    let wb_xml = match read_zip_string_safe(&mut archive, &workbook_path) {
        Ok(s) => s,
        Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
    };

    let mut rel_map: HashMap<String, String> = HashMap::new();
    if let Some(rels_name) = find_entry_ci(&mut archive, &rels_path_for(&workbook_path))
        && let Ok(rels_xml) = read_zip_string_safe(&mut archive, &rels_name)
    {
        for (id, _, target) in parse_rels(&rels_xml) {
            rel_map.insert(id, resolve_zip_rel(&workbook_path, &target));
        }
    }

    let mut sheets: Vec<(String, String)> = Vec::new();
    {
        let mut reader = Reader::from_str(&wb_xml);
        reader.config_mut().check_end_names = false;
        loop {
            match reader.read_event() {
                Ok(Event::Start(e)) | Ok(Event::Empty(e)) => {
                    if local_name(e.name().as_ref()) == b"sheet" {
                        let name = attr_value(&e, b"name").unwrap_or_else(|| "Sheet".to_string());
                        let rid = attr_value(&e, b"id").unwrap_or_default();
                        if let Some(target) = rel_map.get(&rid) {
                            sheets.push((name, target.clone()));
                        }
                    }
                }
                Ok(Event::Eof) | Err(_) => break,
                _ => {}
            }
        }
    }

    let shared_strings = if let Some(ss_name) = find_entry_ci(&mut archive, "xl/sharedStrings.xml")
    {
        let Ok(entry) = archive.by_name(&ss_name) else {
            return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
        };
        let limited = entry.take(MAX_XML_STREAM_BYTES + 1);
        let mut reader = BufReader::new(limited);
        let parsed = parse_shared_strings_reader(&mut reader, cancelled)?;
        if reader.into_inner().limit() == 0 {
            return Ok(ExtractOutcome::Skipped(SkipReason::TooLarge));
        }
        parsed
    } else {
        Vec::new()
    };

    let mut blocks = Vec::new();
    for (sheet_index, (sheet_name, target)) in sheets.into_iter().enumerate() {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let Some(actual) = find_entry_ci(&mut archive, &target) else {
            continue;
        };
        let Ok(entry) = archive.by_name(&actual) else {
            return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
        };
        let limited = entry.take(MAX_XML_STREAM_BYTES + 1);
        let mut reader = BufReader::new(limited);
        extract_xlsx_sheet_reader(
            &mut reader,
            sheet_index,
            &sheet_name,
            &shared_strings,
            cancelled,
            &mut blocks,
        )?;
        if reader.into_inner().limit() == 0 {
            return Ok(ExtractOutcome::Skipped(SkipReason::TooLarge));
        }
    }

    Ok(ExtractOutcome::Ok(blocks))
}

// ============================================================================
// PPTX
// ============================================================================

fn extract_pptx_xml_paragraphs_reader<R: BufRead>(
    input: R,
    cancelled: &AtomicBool,
) -> Result<Vec<String>, ()> {
    let mut reader = Reader::from_reader(input);
    reader.config_mut().trim_text(false);
    reader.config_mut().check_end_names = false;

    let mut buf = Vec::with_capacity(4096);
    let mut paras = Vec::new();
    let mut in_p = false;
    let mut in_t = false;
    let mut cur = String::new();

    loop {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        buf.clear();
        match reader.read_event_into(&mut buf) {
            Ok(Event::Eof) => break,
            Ok(Event::Start(e)) => match local_name(e.name().as_ref()) {
                b"p" => {
                    in_p = true;
                    cur.clear();
                }
                b"t" if in_p => in_t = true,
                b"br" if in_p => cur.push('\n'),
                b"tab" if in_p => cur.push('\t'),
                _ => {}
            },
            Ok(Event::Empty(e)) => match local_name(e.name().as_ref()) {
                b"br" if in_p => cur.push('\n'),
                b"tab" if in_p => cur.push('\t'),
                _ => {}
            },
            Ok(Event::Text(e)) => {
                if in_t && let Ok(txt) = e.unescape() {
                    cur.push_str(&txt);
                }
            }
            Ok(Event::End(e)) => match local_name(e.name().as_ref()) {
                b"t" => in_t = false,
                b"p" => {
                    in_p = false;
                    if !cur.trim().is_empty() {
                        paras.push(std::mem::take(&mut cur));
                    } else {
                        cur.clear();
                    }
                }
                _ => {}
            },
            Ok(_) => {}
            Err(_) => break,
        }
    }
    Ok(paras)
}

pub fn extract_pptx_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    let mut archive = match open_verified_zip(path, true, cancelled)? {
        Ok(z) => z,
        Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
    };

    let pres_path = find_entry_ci(&mut archive, "ppt/presentation.xml");
    let mut slide_paths: Vec<String> = Vec::new();

    if let Some(pres) = pres_path
        && let Ok(pres_xml) = read_zip_string_safe(&mut archive, &pres)
    {
        let mut rel_map: HashMap<String, String> = HashMap::new();
        if let Some(rels_name) = find_entry_ci(&mut archive, &rels_path_for(&pres))
            && let Ok(rels_xml) = read_zip_string_safe(&mut archive, &rels_name)
        {
            for (id, rel_type, target) in parse_rels(&rels_xml) {
                if rel_type.ends_with("/slide") {
                    rel_map.insert(id, resolve_zip_rel(&pres, &target));
                }
            }
        }
        let mut reader = Reader::from_str(&pres_xml);
        reader.config_mut().check_end_names = false;
        loop {
            match reader.read_event() {
                Ok(Event::Start(e)) | Ok(Event::Empty(e)) => {
                    if local_name(e.name().as_ref()) == b"sldId"
                        && let Some(rid) = attr_value(&e, b"id")
                        && let Some(target) = rel_map.get(&rid)
                    {
                        slide_paths.push(target.clone());
                    }
                }
                Ok(Event::Eof) | Err(_) => break,
                _ => {}
            }
        }
    }

    if slide_paths.is_empty() {
        let mut fallback: Vec<(usize, String)> = Vec::new();
        for i in 0..archive.len() {
            if let Ok(entry) = archive.by_index_raw(i) {
                let name = entry.name().to_string();
                let lower = name.to_ascii_lowercase();
                if let Some(rest) = lower.strip_prefix("ppt/slides/slide")
                    && let Some(num) = rest.strip_suffix(".xml").and_then(|d| d.parse::<usize>().ok())
                {
                    fallback.push((num, name));
                }
            }
        }
        fallback.sort_by_key(|(n, _)| *n);
        slide_paths = fallback.into_iter().map(|(_, p)| p).collect();
    }

    if slide_paths.is_empty() {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    }

    let mut blocks = Vec::new();
    for (slide_index, sp) in slide_paths.into_iter().enumerate() {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let Some(actual) = find_entry_ci(&mut archive, &sp) else {
            continue;
        };
        {
            let Ok(entry) = archive.by_name(&actual) else {
                return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
            };
            let limited = entry.take(MAX_XML_STREAM_BYTES + 1);
            let mut reader = BufReader::new(limited);
            for para in extract_pptx_xml_paragraphs_reader(&mut reader, cancelled)? {
                blocks.push(ExtractedBlock {
                    text: para,
                    locator: BlockLocator::Pptx {
                        slide_index,
                        in_notes: false,
                    },
                });
            }
            if reader.into_inner().limit() == 0 {
                return Ok(ExtractOutcome::Skipped(SkipReason::TooLarge));
            }
        }
        if let Some(rels_name) = find_entry_ci(&mut archive, &rels_path_for(&actual))
            && let Ok(rels_xml) = read_zip_string_safe(&mut archive, &rels_name)
        {
            for (_, rel_type, target) in parse_rels(&rels_xml) {
                if rel_type.ends_with("/notesSlide") {
                    let resolved = resolve_zip_rel(&actual, &target);
                    if let Some(notes_actual) = find_entry_ci(&mut archive, &resolved) {
                        let Ok(entry) = archive.by_name(&notes_actual) else {
                            return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
                        };
                        let limited = entry.take(MAX_XML_STREAM_BYTES + 1);
                        let mut reader = BufReader::new(limited);
                        for para in extract_pptx_xml_paragraphs_reader(&mut reader, cancelled)? {
                            blocks.push(ExtractedBlock {
                                text: para,
                                locator: BlockLocator::Pptx {
                                    slide_index,
                                    in_notes: true,
                                },
                            });
                        }
                        if reader.into_inner().limit() == 0 {
                            return Ok(ExtractOutcome::Skipped(SkipReason::TooLarge));
                        }
                    }
                    break;
                }
            }
        }
    }

    Ok(ExtractOutcome::Ok(blocks))
}

// ============================================================================
// EPUB
// ============================================================================

fn epub_has_drm<R: Read + Seek>(archive: &mut zip::ZipArchive<R>) -> bool {
    if find_entry_ci(archive, "META-INF/rights.xml").is_some() {
        return true;
    }
    let Some(enc_name) = find_entry_ci(archive, "META-INF/encryption.xml") else {
        return false;
    };
    let Ok(xml) = read_zip_string_safe(archive, &enc_name) else {
        return true;
    };
    let mut reader = Reader::from_str(&xml);
    reader.config_mut().check_end_names = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) => {
                if local_name(e.name().as_ref()) == b"EncryptionMethod" {
                    let alg = attr_value(&e, b"Algorithm").unwrap_or_default();
                    if alg != IDPF_FONT_OBFUSCATION && alg != ADOBE_FONT_OBFUSCATION {
                        return true;
                    }
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    false
}

pub fn extract_epub_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    let mut archive = match open_verified_zip(path, false, cancelled)? {
        Ok(z) => z,
        Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
    };

    if epub_has_drm(&mut archive) {
        return Ok(ExtractOutcome::Skipped(SkipReason::Encrypted));
    }

    let Some(container_name) = find_entry_ci(&mut archive, "META-INF/container.xml") else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    };
    let container_xml = match read_zip_string_safe(&mut archive, &container_name) {
        Ok(s) => s,
        Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
    };

    let mut opf_raw: Option<String> = None;
    {
        let mut reader = Reader::from_str(&container_xml);
        reader.config_mut().check_end_names = false;
        loop {
            match reader.read_event() {
                Ok(Event::Start(e)) | Ok(Event::Empty(e)) => {
                    if local_name(e.name().as_ref()) == b"rootfile"
                        && let Some(fp) = attr_value(&e, b"full-path")
                    {
                        opf_raw = Some(fp);
                        break;
                    }
                }
                Ok(Event::Eof) | Err(_) => break,
                _ => {}
            }
        }
    }
    let Some(opf_raw) = opf_raw else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    };
    let Some(opf_path) = find_entry_ci(&mut archive, &resolve_zip_rel("", &opf_raw)) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    };
    let opf_xml = match read_zip_string_safe(&mut archive, &opf_path) {
        Ok(s) => s,
        Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
    };

    let mut manifest: HashMap<String, String> = HashMap::new();
    let mut spine_ids: Vec<String> = Vec::new();
    {
        let mut reader = Reader::from_str(&opf_xml);
        reader.config_mut().check_end_names = false;
        loop {
            match reader.read_event() {
                Ok(Event::Start(e)) | Ok(Event::Empty(e)) => match local_name(e.name().as_ref()) {
                    b"item" => {
                        if let (Some(id), Some(href)) =
                            (attr_value(&e, b"id"), attr_value(&e, b"href"))
                        {
                            let decoded_href = percent_decode_basic(&href);
                            manifest.insert(id, resolve_zip_rel(&opf_path, &decoded_href));
                        }
                    }
                    b"itemref" => {
                        if let Some(idref) = attr_value(&e, b"idref") {
                            spine_ids.push(idref);
                        }
                    }
                    _ => {}
                },
                Ok(Event::Eof) | Err(_) => break,
                _ => {}
            }
        }
    }

    if spine_ids.is_empty() {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    }

    let mut blocks = Vec::new();
    for (spine_index, idref) in spine_ids.into_iter().enumerate() {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let Some(target) = manifest.get(&idref) else {
            continue;
        };
        let Some(actual) = find_entry_ci(&mut archive, target) else {
            continue;
        };
        let bytes = match read_zip_bytes_safe(&mut archive, &actual) {
            Ok(b) => b,
            Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
        };
        let Some(text) = decode_smart_text(&bytes) else {
            continue;
        };
        let mut chapter_offset = 0usize;
        for blk in extract_html_blocks(&text) {
            let len_u16: usize = blk.chars().map(char::len_utf16).sum();
            blocks.push(ExtractedBlock {
                text: blk,
                locator: BlockLocator::Epub {
                    spine_index,
                    char_offset: chapter_offset,
                },
            });
            chapter_offset += len_u16 + 2;
        }
    }

    Ok(ExtractOutcome::Ok(blocks))
}

fn percent_decode_basic(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3])
                && let Ok(val) = u8::from_str_radix(hex, 16)
            {
                out.push(val);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

// ============================================================================
// XMIND
// ============================================================================

fn xmind_note_text(notes: Option<&Value>) -> Option<String> {
    let obj = notes?.as_object()?;
    if let Some(plain) = obj
        .get("plain")
        .and_then(Value::as_object)
        .and_then(|p| p.get("content"))
        .and_then(Value::as_str)
    {
        return Some(plain.to_owned());
    }
    if let Some(rich) = obj
        .get("realHTML")
        .and_then(Value::as_object)
        .and_then(|p| p.get("content"))
        .and_then(Value::as_str)
    {
        return Some(extract_html_blocks(rich).join("\n"));
    }
    None
}

fn collect_xmind_topic(
    topic: &serde_json::Map<String, Value>,
    sheet_index: usize,
    depth: usize,
    out: &mut Vec<ExtractedBlock>,
) {
    if depth > 256 {
        return;
    }
    let topic_id = topic.get("id").and_then(Value::as_str).map(str::to_owned);
    if let Some(title) = topic.get("title").and_then(Value::as_str)
        && !title.trim().is_empty()
    {
        out.push(ExtractedBlock {
            text: title.to_owned(),
            locator: BlockLocator::Xmind {
                sheet_index,
                topic_id: topic_id.clone(),
            },
        });
    }
    if let Some(labels) = topic.get("labels").and_then(Value::as_array) {
        let joined: Vec<&str> = labels
            .iter()
            .filter_map(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .collect();
        if !joined.is_empty() {
            out.push(ExtractedBlock {
                text: joined.join(", "),
                locator: BlockLocator::Xmind {
                    sheet_index,
                    topic_id: topic_id.clone(),
                },
            });
        }
    }
    if let Some(note) = xmind_note_text(topic.get("notes"))
        && !note.trim().is_empty()
    {
        out.push(ExtractedBlock {
            text: note,
            locator: BlockLocator::Xmind {
                sheet_index,
                topic_id: topic_id.clone(),
            },
        });
    }
    if let Some(children) = topic.get("children").and_then(Value::as_object) {
        for list_val in children.values() {
            if let Some(arr) = list_val.as_array() {
                for child in arr {
                    if let Some(obj) = child.as_object() {
                        collect_xmind_topic(obj, sheet_index, depth + 1, out);
                    }
                }
            }
        }
    }
}

pub fn extract_xmind_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    let mut archive = match open_verified_zip(path, false, cancelled)? {
        Ok(z) => z,
        Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
    };

    if let Some(m_name) = find_entry_ci(&mut archive, "manifest.json")
        && let Ok(m_str) = read_zip_string_safe(&mut archive, &m_name)
        && let Ok(Value::Object(manifest)) = serde_json::from_str::<Value>(&m_str)
        && let Some(Value::Object(entries)) = manifest.get("file-entries")
        && entries
            .values()
            .any(|v| v.as_object().is_some_and(|m| m.contains_key("encryption-data")))
    {
        return Ok(ExtractOutcome::Skipped(SkipReason::Encrypted));
    }

    let Some(content_name) = find_entry_ci(&mut archive, "content.json") else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Unsupported));
    };
    let content_str = match read_zip_string_safe(&mut archive, &content_name) {
        Ok(s) => s,
        Err(reason) => return Ok(ExtractOutcome::Skipped(reason)),
    };
    let Ok(Value::Array(sheets)) = serde_json::from_str::<Value>(content_str.trim_start_matches('\u{FEFF}')) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    };

    let mut blocks = Vec::new();
    for (sheet_index, sheet) in sheets.iter().enumerate() {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let Some(obj) = sheet.as_object() else {
            continue;
        };
        if let Some(title) = obj.get("title").and_then(Value::as_str)
            && !title.trim().is_empty()
        {
            blocks.push(ExtractedBlock {
                text: title.to_owned(),
                locator: BlockLocator::Xmind {
                    sheet_index,
                    topic_id: None,
                },
            });
        }
        if let Some(root) = obj.get("rootTopic").and_then(Value::as_object) {
            collect_xmind_topic(root, sheet_index, 0, &mut blocks);
        }
    }

    Ok(ExtractOutcome::Ok(blocks))
}
