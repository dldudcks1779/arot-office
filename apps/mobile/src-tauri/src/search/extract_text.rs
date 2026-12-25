use crate::search::matcher::{CompiledQuery, match_single_block};
use crate::search::types::{
    BlockLocator, ExtractOutcome, ExtractedBlock, SearchSentenceHit, SkipReason,
};
use encoding_rs::{BIG5, EUC_KR, Encoding, GB18030, SHIFT_JIS, UTF_16BE, UTF_16LE, WINDOWS_1252};
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

const CHUNK_BYTES: usize = 256 * 1024;
const SAMPLE_BYTES: usize = 64 * 1024;
/// Text/Markdown files above 2 MiB are streamed directly through the matcher without materializing
/// every line into a single in-memory `Vec<ExtractedBlock>` or bloating the search index.
pub const STREAMING_TEXT_THRESHOLD_BYTES: u64 = 2 * 1024 * 1024;

// Frequent Korean syllables for CP949 / EUC-KR detection (aligned with `parse-sidecar`).
const COMMON_HANGUL: &str = concat!(
    "이다는의에한로을하가서기은대지고사어으국를인도시년과적수자정구제있부리학교전나일주되해스장역경라었화들원아중만공상계와며성관문동등여그보개선",
    "유식용세비영민위조명회했게터산분치연소면방반거통된울미발음생업재행법월단진육체간드러운우포피종요것였양르할차무당강모신데실작커후오마심프현료",
    "물내트따병표설특남외초야점같른력각타축건권함본또술형출안천립많때준려두류별더래바예록카급입호평금매태근능임크향불추최레목환결약파독루및군노까"
);

fn is_utf32_bom(bytes: &[u8]) -> bool {
    (bytes.len() >= 4 && bytes[..4] == [0x00, 0x00, 0xFE, 0xFF])
        || (bytes.len() >= 4 && bytes[..4] == [0xFF, 0xFE, 0x00, 0x00])
}

fn looks_korean(text: &str) -> bool {
    let mut non_ascii = 0usize;
    let mut hangul = 0usize;
    let mut common = 0usize;
    for ch in text.chars() {
        let code = ch as u32;
        if code < 0x80 {
            continue;
        }
        non_ascii += 1;
        if !(0xAC00..=0xD7A3).contains(&code) {
            continue;
        }
        hangul += 1;
        if COMMON_HANGUL.contains(ch) {
            common += 1;
        }
    }
    hangul >= 3
        && (hangul as f64) / (non_ascii as f64) >= 0.75
        && (common as f64) / (hangul as f64) >= 0.5
}

fn score_decoded(text: &str) -> i64 {
    let mut value: i64 = 0;
    for ch in text.chars() {
        let code = ch as u32;
        if ch == '\u{FFFD}' {
            value -= 20;
        } else if code < 0x20 && ch != '\n' && ch != '\r' && ch != '\t' {
            value -= 10;
        } else if code < 0x7f {
            value += 1;
        } else if (0xFF61..=0xFF9F).contains(&code) {
            value -= 2;
        } else if (0x3000..=0x9FFF).contains(&code)
            || (0xAC00..=0xD7AF).contains(&code)
            || (0xFF00..=0xFFEF).contains(&code)
        {
            value += 2;
        }
    }
    value
}

fn sniff_utf16_without_bom(bytes: &[u8]) -> Option<&'static Encoding> {
    let sample = &bytes[..bytes.len().min(1024)];
    let mut pairs = 0usize;
    let mut even_nul = 0usize;
    let mut odd_nul = 0usize;
    let mut i = 0;
    while i + 1 < sample.len() {
        pairs += 1;
        if sample[i] == 0 {
            even_nul += 1;
        }
        if sample[i + 1] == 0 {
            odd_nul += 1;
        }
        i += 2;
    }
    if pairs < 2 || ((even_nul + odd_nul) as f64) / ((pairs * 2) as f64) < 0.05 {
        return None;
    }
    Some(if odd_nul >= even_nul { UTF_16LE } else { UTF_16BE })
}

/// Detects the encoding of a text sample (UTF-8, UTF-16 LE/BE, CP949/EUC-KR Korean heuristic,
/// or best-scoring legacy charset). Returns `(encoding, bom_len)`.
pub fn detect_text_encoding(sample: &[u8]) -> Option<(&'static Encoding, usize)> {
    if is_utf32_bom(sample) {
        return None;
    }
    if sample.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return Some((encoding_rs::UTF_8, 3));
    }
    if sample.starts_with(&[0xFF, 0xFE]) {
        return Some((UTF_16LE, 2));
    }
    if sample.starts_with(&[0xFE, 0xFF]) {
        return Some((UTF_16BE, 2));
    }
    if let Some(enc) = sniff_utf16_without_bom(sample) {
        return Some((enc, 0));
    }
    // Trim a possibly truncated trailing UTF-8 multibyte sequence when testing the sample window.
    let valid_utf8 = match std::str::from_utf8(sample) {
        Ok(_) => true,
        Err(e) => e.error_len().is_none(),
    };
    if valid_utf8 {
        return Some((encoding_rs::UTF_8, 0));
    }
    let (korean, had_errors) = EUC_KR.decode_without_bom_handling(sample);
    if !had_errors && looks_korean(&korean) {
        return Some((EUC_KR, 0));
    }
    let mut best_enc = encoding_rs::UTF_8;
    let mut best_score = score_decoded(&String::from_utf8_lossy(sample));
    for enc in [EUC_KR, GB18030, SHIFT_JIS, BIG5, WINDOWS_1252] {
        let (cand, _) = enc.decode_without_bom_handling(sample);
        let sc = score_decoded(&cand);
        if sc > best_score {
            best_score = sc;
            best_enc = enc;
        }
    }
    Some((best_enc, 0))
}

pub fn decode_smart_text(bytes: &[u8]) -> Option<String> {
    let (enc, bom_len) = detect_text_encoding(&bytes[..bytes.len().min(SAMPLE_BYTES)])?;
    let payload = &bytes[bom_len.min(bytes.len())..];
    let (decoded, _) = enc.decode_without_bom_handling(payload);
    Some(decoded.into_owned())
}

/// Streams a plain text or Markdown file in 256 KB chunks without loading the entire file at once,
/// tracking 1-based line numbers and 0-based UTF-16 character offsets.
pub fn extract_text_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    if cancelled.load(Ordering::Acquire) {
        return Err(());
    }
    let Ok(mut file) = File::open(path) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::ReadError));
    };

    let mut head = vec![0u8; SAMPLE_BYTES];
    let head_len = match file.read(&mut head) {
        Ok(n) => n,
        Err(_) => return Ok(ExtractOutcome::Skipped(SkipReason::ReadError)),
    };
    head.truncate(head_len);
    if head.is_empty() {
        return Ok(ExtractOutcome::Ok(Vec::new()));
    }
    let Some((encoding, bom_len)) = detect_text_encoding(&head) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Unsupported));
    };

    let mut decoder = encoding.new_decoder_without_bom_handling();
    let mut blocks = Vec::new();
    let mut pending_line = String::new();
    let mut line_number: usize = 1;
    let mut line_u16_start: usize = 0;
    let mut cur_u16_offset: usize = 0;
    // Normalize CRLF / standalone CR to LF (1 UTF-16 code unit per line break) so offsets match
    // the mobile Markdown/text editor (`\r\n` -> `\n`).
    let mut pending_cr = false;

    let mut feed_decoded = |chunk_str: &str| {
        for ch in chunk_str.chars() {
            if pending_cr {
                if !pending_line.trim().is_empty() {
                    blocks.push(ExtractedBlock {
                        text: std::mem::take(&mut pending_line),
                        locator: BlockLocator::Text {
                            line_number,
                            char_offset: line_u16_start,
                        },
                    });
                } else {
                    pending_line.clear();
                }
                line_number += 1;
                cur_u16_offset += 1;
                line_u16_start = cur_u16_offset;
                pending_cr = false;
                if ch == '\n' {
                    continue;
                }
            }
            if ch == '\r' {
                pending_cr = true;
            } else if ch == '\n' {
                if !pending_line.trim().is_empty() {
                    blocks.push(ExtractedBlock {
                        text: std::mem::take(&mut pending_line),
                        locator: BlockLocator::Text {
                            line_number,
                            char_offset: line_u16_start,
                        },
                    });
                } else {
                    pending_line.clear();
                }
                line_number += 1;
                cur_u16_offset += 1;
                line_u16_start = cur_u16_offset;
            } else {
                pending_line.push(ch);
                cur_u16_offset += ch.len_utf16();
            }
        }
    };

    let mut decode_buf = String::with_capacity(CHUNK_BYTES * 2);
    let mut process_bytes = |slice: &[u8], last: bool, feed: &mut dyn FnMut(&str)| {
        let mut offset = 0usize;
        loop {
            decode_buf.clear();
            let (result, read, _) = decoder.decode_to_string(
                &slice[offset..],
                &mut decode_buf,
                last && offset == slice.len(),
            );
            if !decode_buf.is_empty() {
                feed(&decode_buf);
            }
            offset += read;
            match result {
                encoding_rs::CoderResult::InputEmpty => {
                    if last && offset < slice.len() {
                        continue;
                    }
                    if last {
                        decode_buf.clear();
                        let _ = decoder.decode_to_string(&[], &mut decode_buf, true);
                        if !decode_buf.is_empty() {
                            feed(&decode_buf);
                        }
                    }
                    break;
                }
                encoding_rs::CoderResult::OutputFull => continue,
            }
        }
    };

    let first_payload = &head[bom_len.min(head.len())..];
    let mut chunk = vec![0u8; CHUNK_BYTES];
    let next_n = match file.read(&mut chunk) {
        Ok(n) => n,
        Err(_) => return Ok(ExtractOutcome::Skipped(SkipReason::ReadError)),
    };
    process_bytes(first_payload, next_n == 0, &mut feed_decoded);

    let mut pending_len = next_n;
    while pending_len > 0 {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let mut next_chunk = vec![0u8; CHUNK_BYTES];
        let after_n = match file.read(&mut next_chunk) {
            Ok(n) => n,
            Err(_) => return Ok(ExtractOutcome::Skipped(SkipReason::ReadError)),
        };
        process_bytes(&chunk[..pending_len], after_n == 0, &mut feed_decoded);
        chunk = next_chunk;
        pending_len = after_n;
    }

    if !pending_line.trim().is_empty() {
        blocks.push(ExtractedBlock {
            text: pending_line,
            locator: BlockLocator::Text {
                line_number,
                char_offset: line_u16_start,
            },
        });
    }

    Ok(ExtractOutcome::Ok(blocks))
}

/// Streams a large plain-text / Markdown file in 256 KB chunks directly into `match_single_block`
/// so multi-ten-megabyte files (e.g. 25–40 MB logs or drafts) keep peak memory under ~1 MB.
pub fn stream_match_text_file(
    path: &Path,
    doc_id: &str,
    query: &CompiledQuery,
    cancelled: &AtomicBool,
) -> Result<Result<Vec<SearchSentenceHit>, SkipReason>, ()> {
    if cancelled.load(Ordering::Acquire) {
        return Err(());
    }
    let Ok(mut file) = File::open(path) else {
        return Ok(Err(SkipReason::ReadError));
    };

    let mut head = vec![0u8; SAMPLE_BYTES];
    let head_len = match file.read(&mut head) {
        Ok(n) => n,
        Err(_) => return Ok(Err(SkipReason::ReadError)),
    };
    head.truncate(head_len);
    if head.is_empty() {
        return Ok(Ok(Vec::new()));
    }
    let Some((encoding, bom_len)) = detect_text_encoding(&head) else {
        return Ok(Err(SkipReason::Unsupported));
    };

    let mut decoder = encoding.new_decoder_without_bom_handling();
    let mut hits = Vec::new();
    let mut hit_seq = 0usize;
    let mut pending_line = String::new();
    let mut line_number: usize = 1;
    let mut line_u16_start: usize = 0;
    let mut cur_u16_offset: usize = 0;
    let mut pending_cr = false;

    let mut flush_line = |line_text: &str, ln: usize, u16_start: usize| {
        if !line_text.trim().is_empty() {
            let blk = ExtractedBlock {
                text: line_text.to_string(),
                locator: BlockLocator::Text {
                    line_number: ln,
                    char_offset: u16_start,
                },
            };
            match_single_block(doc_id, &blk, query, &mut hit_seq, &mut hits);
        }
    };

    let mut feed_decoded = |chunk_str: &str| {
        for ch in chunk_str.chars() {
            if pending_cr {
                flush_line(&pending_line, line_number, line_u16_start);
                pending_line.clear();
                line_number += 1;
                cur_u16_offset += 1;
                line_u16_start = cur_u16_offset;
                pending_cr = false;
                if ch == '\n' {
                    continue;
                }
            }
            if ch == '\r' {
                pending_cr = true;
            } else if ch == '\n' {
                flush_line(&pending_line, line_number, line_u16_start);
                pending_line.clear();
                line_number += 1;
                cur_u16_offset += 1;
                line_u16_start = cur_u16_offset;
            } else {
                pending_line.push(ch);
                cur_u16_offset += ch.len_utf16();
                // Bound memory if a single unbroken line exceeds 2 MiB of chars.
                if pending_line.len() >= CHUNK_BYTES * 8 {
                    flush_line(&pending_line, line_number, line_u16_start);
                    pending_line.clear();
                    line_u16_start = cur_u16_offset;
                }
            }
        }
    };

    let mut decode_buf = String::with_capacity(CHUNK_BYTES * 2);
    let mut process_bytes = |slice: &[u8], last: bool, feed: &mut dyn FnMut(&str)| {
        let mut offset = 0usize;
        loop {
            decode_buf.clear();
            let (result, read, _) = decoder.decode_to_string(
                &slice[offset..],
                &mut decode_buf,
                last && offset == slice.len(),
            );
            if !decode_buf.is_empty() {
                feed(&decode_buf);
            }
            offset += read;
            match result {
                encoding_rs::CoderResult::InputEmpty => {
                    if last && offset < slice.len() {
                        continue;
                    }
                    if last {
                        decode_buf.clear();
                        let _ = decoder.decode_to_string(&[], &mut decode_buf, true);
                        if !decode_buf.is_empty() {
                            feed(&decode_buf);
                        }
                    }
                    break;
                }
                encoding_rs::CoderResult::OutputFull => continue,
            }
        }
    };

    let first_payload = &head[bom_len.min(head.len())..];
    let mut chunk = vec![0u8; CHUNK_BYTES];
    let next_n = match file.read(&mut chunk) {
        Ok(n) => n,
        Err(_) => return Ok(Err(SkipReason::ReadError)),
    };
    process_bytes(first_payload, next_n == 0, &mut feed_decoded);

    let mut pending_len = next_n;
    while pending_len > 0 {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let mut next_chunk = vec![0u8; CHUNK_BYTES];
        let after_n = match file.read(&mut next_chunk) {
            Ok(n) => n,
            Err(_) => return Ok(Err(SkipReason::ReadError)),
        };
        process_bytes(&chunk[..pending_len], after_n == 0, &mut feed_decoded);
        chunk = next_chunk;
        pending_len = after_n;
    }

    flush_line(&pending_line, line_number, line_u16_start);

    Ok(Ok(hits))
}

/// Parses a CSV file (with UTF-8 / UTF-16 / CP949 detection) into Sheet cell blocks so jumping
/// lands directly on the matched cell in the mobile spreadsheet editor.
pub fn extract_csv_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    if cancelled.load(Ordering::Acquire) {
        return Err(());
    }
    let Ok(bytes) = std::fs::read(path) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::ReadError));
    };
    let Some(text) = decode_smart_text(&bytes) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Unsupported));
    };

    let mut blocks = Vec::new();
    let mut row = 0usize;
    let mut col = 0usize;
    let mut cell = String::new();
    let mut in_quotes = false;
    let mut chars = text.chars().peekable();

    while let Some(ch) = chars.next() {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    cell.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                cell.push(ch);
            }
        } else {
            match ch {
                '"' if cell.is_empty() => {
                    in_quotes = true;
                }
                ',' => {
                    if !cell.trim().is_empty() {
                        blocks.push(ExtractedBlock {
                            text: std::mem::take(&mut cell),
                            locator: BlockLocator::Sheet {
                                sheet_index: 0,
                                sheet_name: String::new(),
                                row,
                                col,
                            },
                        });
                    } else {
                        cell.clear();
                    }
                    col += 1;
                }
                '\r' => {
                    if chars.peek() == Some(&'\n') {
                        chars.next();
                    }
                    if !cell.trim().is_empty() {
                        blocks.push(ExtractedBlock {
                            text: std::mem::take(&mut cell),
                            locator: BlockLocator::Sheet {
                                sheet_index: 0,
                                sheet_name: String::new(),
                                row,
                                col,
                            },
                        });
                    } else {
                        cell.clear();
                    }
                    row += 1;
                    col = 0;
                }
                '\n' => {
                    if !cell.trim().is_empty() {
                        blocks.push(ExtractedBlock {
                            text: std::mem::take(&mut cell),
                            locator: BlockLocator::Sheet {
                                sheet_index: 0,
                                sheet_name: String::new(),
                                row,
                                col,
                            },
                        });
                    } else {
                        cell.clear();
                    }
                    row += 1;
                    col = 0;
                }
                _ => cell.push(ch),
            }
        }
    }
    if !cell.trim().is_empty() {
        blocks.push(ExtractedBlock {
            text: cell,
            locator: BlockLocator::Sheet {
                sheet_index: 0,
                sheet_name: String::new(),
                row,
                col,
            },
        });
    }

    Ok(ExtractOutcome::Ok(blocks))
}

pub fn decode_html_entities(raw: &str) -> String {
    if !raw.contains('&') {
        return raw.to_owned();
    }
    let bytes = raw.as_bytes();
    let mut out = String::with_capacity(raw.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'&'
            && let Some(rel_semi) = raw[i + 1..].find(';')
            && rel_semi <= 12
        {
            let ent = &raw[i + 1..i + 1 + rel_semi];
            let resolved = if let Some(rest) = ent.strip_prefix('#') {
                let code = if let Some(hex) =
                    rest.strip_prefix('x').or_else(|| rest.strip_prefix('X'))
                {
                    u32::from_str_radix(hex, 16).ok()
                } else {
                    rest.parse::<u32>().ok()
                };
                code.filter(|&c| c > 0 && c <= 0x10FFFF)
                    .and_then(char::from_u32)
                    .map(|c| c.to_string())
            } else {
                match ent {
                    "amp" => Some("&".to_owned()),
                    "lt" => Some("<".to_owned()),
                    "gt" => Some(">".to_owned()),
                    "quot" => Some("\"".to_owned()),
                    "apos" => Some("'".to_owned()),
                    "nbsp" => Some(" ".to_owned()),
                    "mdash" => Some("\u{2014}".to_owned()),
                    "ndash" => Some("\u{2013}".to_owned()),
                    "hellip" => Some("\u{2026}".to_owned()),
                    "copy" => Some("\u{00A9}".to_owned()),
                    "lsquo" => Some("\u{2018}".to_owned()),
                    "rsquo" => Some("\u{2019}".to_owned()),
                    "ldquo" => Some("\u{201C}".to_owned()),
                    "rdquo" => Some("\u{201D}".to_owned()),
                    _ => None,
                }
            };
            if let Some(val) = resolved {
                out.push_str(&val);
                i += rel_semi + 2;
                continue;
            }
        }
        let ch = raw[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn is_html_block_tag(tag: &str) -> bool {
    matches!(
        tag,
        "p" | "div"
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "h5"
            | "h6"
            | "li"
            | "tr"
            | "td"
            | "th"
            | "blockquote"
            | "pre"
            | "section"
            | "article"
            | "header"
            | "footer"
            | "aside"
            | "main"
            | "dd"
            | "dt"
            | "figcaption"
            | "caption"
            | "summary"
    )
}

fn is_html_skip_tag(tag: &str) -> bool {
    matches!(tag, "script" | "style" | "head" | "noscript" | "template" | "svg" | "math")
}

/// Strips HTML/XHTML markup into plain-text blocks (shared by `.html`/`.htm` and EPUB chapters).
pub fn extract_html_blocks(source: &str) -> Vec<String> {
    let bytes = source.as_bytes();
    let mut blocks = Vec::new();
    let mut current = String::new();
    let mut skip_tag: Option<String> = None;
    let mut i = 0;

    let flush = |cur: &mut String, out: &mut Vec<String>| {
        let collapsed: String = cur
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        cur.clear();
        if !collapsed.is_empty() {
            out.push(collapsed);
        }
    };

    while i < bytes.len() {
        if bytes[i] != b'<' {
            let next_lt = source[i..].find('<').map(|p| i + p).unwrap_or(bytes.len());
            if skip_tag.is_none() {
                current.push_str(&decode_html_entities(&source[i..next_lt]));
            }
            i = next_lt;
            continue;
        }
        if source[i..].starts_with("<!--") {
            i = source[i + 4..]
                .find("-->")
                .map(|p| i + 4 + p + 3)
                .unwrap_or(bytes.len());
            continue;
        }
        if source[i..].starts_with("<![CDATA[") {
            let end = source[i + 9..]
                .find("]]>")
                .map(|p| i + 9 + p)
                .unwrap_or(bytes.len());
            if skip_tag.is_none() {
                current.push_str(&source[i + 9..end]);
            }
            i = (end + 3).min(bytes.len());
            continue;
        }
        if source[i..].starts_with("<?") || source[i..].starts_with("<!") {
            i = source[i + 2..]
                .find('>')
                .map(|p| i + 2 + p + 1)
                .unwrap_or(bytes.len());
            continue;
        }

        // Find tag end honoring quoted attributes.
        let is_close = i + 1 < bytes.len() && bytes[i + 1] == b'/';
        let name_start = if is_close { i + 2 } else { i + 1 };
        let mut j = name_start;
        while j < bytes.len()
            && !matches!(bytes[j], b' ' | b'\t' | b'\n' | b'\r' | b'/' | b'>')
        {
            j += 1;
        }
        let raw_name = &source[name_start..j];
        let local = raw_name
            .rsplit(':')
            .next()
            .unwrap_or(raw_name)
            .to_ascii_lowercase();

        let mut quote: Option<u8> = None;
        let mut k = j;
        while k < bytes.len() {
            let b = bytes[k];
            if let Some(q) = quote {
                if b == q {
                    quote = None;
                }
            } else if b == b'"' || b == b'\'' {
                quote = Some(b);
            } else if b == b'>' {
                break;
            }
            k += 1;
        }
        let self_close = !is_close && k > name_start && k < bytes.len() && bytes[k - 1] == b'/';
        i = (k + 1).min(bytes.len());

        if let Some(ref skipping) = skip_tag {
            if is_close && skipping == &local {
                skip_tag = None;
            }
            continue;
        }

        if !is_close && !self_close && is_html_skip_tag(&local) {
            skip_tag = Some(local);
            continue;
        }

        if local == "br" {
            current.push('\n');
        } else if is_html_block_tag(&local) {
            flush(&mut current, &mut blocks);
        }
    }
    flush(&mut current, &mut blocks);
    blocks
}

pub fn extract_html_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    if cancelled.load(Ordering::Acquire) {
        return Err(());
    }
    let Ok(bytes) = std::fs::read(path) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::ReadError));
    };
    let Some(text) = decode_smart_text(&bytes) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Unsupported));
    };
    let raw_blocks = extract_html_blocks(&text);
    let blocks = raw_blocks
        .into_iter()
        .enumerate()
        .map(|(block_index, t)| ExtractedBlock {
            text: t,
            locator: BlockLocator::Html { block_index },
        })
        .collect();
    Ok(ExtractOutcome::Ok(blocks))
}
