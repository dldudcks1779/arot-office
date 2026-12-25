use crate::search::types::{
    BlockLocator, DocumentJumpTarget, ExtractedBlock, HighlightRange, SearchOptions,
    SearchQueryMode, SearchSentenceHit, col_to_a1,
};
use unicode_normalization::UnicodeNormalization;

const ABBREVIATIONS: &[&str] = &[
    "dr", "mr", "mrs", "ms", "prof", "inc", "ltd", "corp", "co", "jr", "sr", "vs", "etc", "e.g",
    "i.e", "fig", "no", "vol", "st", "p", "pp", "al", "dept", "est", "approx", "jan", "feb",
    "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
];

/// Display threshold above which a single unbroken sentence is windowed around matches while
/// preserving exact UTF-16 highlight indices.
const LONG_SENTENCE_WINDOW_CHARS: usize = 360;
const CONTEXT_BEFORE_CHARS: usize = 120;
const CONTEXT_AFTER_CHARS: usize = 180;

#[derive(Debug, Clone)]
pub struct CompiledQuery {
    pub raw_terms: Vec<String>,
    pub norm_terms: Vec<String>,
    pub norm_excludes: Vec<String>,
    pub mode: SearchQueryMode,
    pub whole_word: bool,
    pub ignore_whitespace: bool,
    pub case_sensitive: bool,
}

impl CompiledQuery {
    pub fn compile(terms: &[String], options: &SearchOptions) -> Option<Self> {
        let mut raw_terms = Vec::new();
        let mut norm_terms = Vec::new();
        let mut norm_excludes = Vec::new();

        for raw in terms {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some(ex) = trimmed.strip_prefix('-') {
                let ex_norm = normalize_term(ex, options.case_sensitive, options.ignore_whitespace);
                if !ex_norm.is_empty() && !norm_excludes.contains(&ex_norm) {
                    norm_excludes.push(ex_norm);
                }
                continue;
            }
            let norm = normalize_term(trimmed, options.case_sensitive, options.ignore_whitespace);
            if !norm.is_empty() && !norm_terms.contains(&norm) {
                raw_terms.push(trimmed.to_string());
                norm_terms.push(norm);
            }
        }
        for ex in &options.exclude_terms {
            let clean = ex.trim().trim_start_matches('-');
            let ex_norm = normalize_term(clean, options.case_sensitive, options.ignore_whitespace);
            if !ex_norm.is_empty() && !norm_excludes.contains(&ex_norm) {
                norm_excludes.push(ex_norm);
            }
        }

        if norm_terms.is_empty() {
            return None;
        }
        Some(Self {
            raw_terms,
            norm_terms,
            norm_excludes,
            mode: options.mode,
            whole_word: options.whole_word,
            ignore_whitespace: options.ignore_whitespace,
            case_sensitive: options.case_sensitive,
        })
    }
}

pub fn normalize_term(input: &str, case_sensitive: bool, ignore_whitespace: bool) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.nfkc() {
        if ignore_whitespace && ch.is_whitespace() {
            continue;
        }
        if case_sensitive {
            out.push(ch);
        } else {
            for lc in ch.to_lowercase() {
                out.push(lc);
            }
        }
    }
    out
}

/// Normalized text plus a mapping from every byte boundary in `norm` back to original UTF-16 code
/// unit ranges `[start_u16, end_u16)` in the source string.
struct NormalizedSentence {
    norm: String,
    /// One entry per char in `norm`: `(norm_byte_start, orig_u16_start, orig_u16_end)`.
    char_map: Vec<(usize, usize, usize)>,
}

fn is_hangul_jamo_combining(ch: char) -> bool {
    let cp = ch as u32;
    // Hangul Jamo medial vowels (1160..=11A7) and trailing consonants (11A8..=11FF),
    // plus Hangul Jamo Extended-B (D7B0..=D7FF).
    (0x1160..=0x11FF).contains(&cp) || (0xD7B0..=0xD7FF).contains(&cp)
}

fn is_combining_mark(ch: char) -> bool {
    let cp = ch as u32;
    (0x0300..=0x036F).contains(&cp)
        || (0x1AB0..=0x1AFF).contains(&cp)
        || (0x1DC0..=0x1DFF).contains(&cp)
        || (0x20D0..=0x20FF).contains(&cp)
        || (0xFE20..=0xFE2F).contains(&cp)
        || is_hangul_jamo_combining(ch)
}

fn build_normalized_map(
    source: &str,
    case_sensitive: bool,
    ignore_whitespace: bool,
) -> NormalizedSentence {
    // Group base characters with trailing combining marks / NFD Hangul Jamo so NFKC recomposes
    // them with exact original UTF-16 spans.
    let chars: Vec<char> = source.chars().collect();
    let mut u16_offsets = Vec::with_capacity(chars.len() + 1);
    let mut cur_u16 = 0usize;
    for &c in &chars {
        u16_offsets.push(cur_u16);
        cur_u16 += c.len_utf16();
    }
    u16_offsets.push(cur_u16);

    let mut norm = String::with_capacity(source.len());
    let mut char_map = Vec::with_capacity(chars.len());
    let mut i = 0;
    while i < chars.len() {
        let cluster_start = i;
        i += 1;
        while i < chars.len() && is_combining_mark(chars[i]) {
            i += 1;
        }
        let orig_u16_start = u16_offsets[cluster_start];
        let orig_u16_end = u16_offsets[i];
        let cluster: String = chars[cluster_start..i].iter().collect();

        for nc in cluster.nfkc() {
            if ignore_whitespace && nc.is_whitespace() {
                continue;
            }
            if case_sensitive {
                let byte_pos = norm.len();
                norm.push(nc);
                char_map.push((byte_pos, orig_u16_start, orig_u16_end));
            } else {
                for lc in nc.to_lowercase() {
                    let byte_pos = norm.len();
                    norm.push(lc);
                    char_map.push((byte_pos, orig_u16_start, orig_u16_end));
                }
            }
        }
    }

    NormalizedSentence { norm, char_map }
}

impl NormalizedSentence {
    fn orig_u16_span(&self, norm_byte_start: usize, norm_byte_end: usize) -> Option<(usize, usize)> {
        let start_idx = self
            .char_map
            .binary_search_by_key(&norm_byte_start, |&(b, _, _)| b)
            .ok()?;
        let mut end_idx = start_idx;
        while end_idx + 1 < self.char_map.len() && self.char_map[end_idx + 1].0 < norm_byte_end {
            end_idx += 1;
        }
        Some((self.char_map[start_idx].1, self.char_map[end_idx].2))
    }

    fn is_word_boundary(&self, norm_byte_start: usize, norm_byte_end: usize) -> bool {
        let before_ok = self.norm[..norm_byte_start]
            .chars()
            .next_back()
            .is_none_or(|c| !c.is_alphanumeric());
        if !before_ok {
            return false;
        }
        // Design 3.3: for Korean words, block only the leading boundary so attached particles
        // and verb endings (`확인` -> `확인이`, `확인합니다`) still match while blocking prefixes
        // like `재확인`. For Latin/numeric terms, enforce both leading and trailing word bounds.
        let ends_with_hangul = self.norm[norm_byte_start..norm_byte_end]
            .chars()
            .next_back()
            .is_some_and(|c| ('\u{AC00}'..='\u{D7A3}').contains(&c));
        if ends_with_hangul {
            return true;
        }
        self.norm[norm_byte_end..]
            .chars()
            .next()
            .is_none_or(|c| !c.is_alphanumeric())
    }
}

/// One sentence segment sliced out of a block, with UTF-16 start offset relative to the block text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SentenceSlice<'a> {
    pub text: &'a str,
    pub u16_start: usize,
    pub u16_end: usize,
}

fn is_closing_punct(ch: char) -> bool {
    matches!(
        ch,
        '"' | '\'' | ')' | ']' | '}' | '”' | '’' | '』' | '」' | '》' | '】' | '>'
    )
}

fn is_inside_url_or_email(text: &str, dot_byte: usize) -> bool {
    // Look back to whitespace boundary for the token containing this dot.
    let token_start = text[..dot_byte]
        .rfind(|c: char| c.is_whitespace())
        .map(|i| i + text[i..].chars().next().map_or(1, char::len_utf8))
        .unwrap_or(0);
    let prefix = &text[token_start..dot_byte];
    let lower = prefix.to_ascii_lowercase();
    if lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("www.")
        || prefix.contains('@')
    {
        return true;
    }
    false
}

fn is_non_splitting_period(text: &str, dot_byte: usize) -> bool {
    let before = &text[..dot_byte];
    let after = &text[dot_byte + 1..];

    // Ellipsis `...` handled at the last dot only.
    if after.starts_with('.') {
        return true;
    }

    let prev_char = before.chars().next_back();
    let next_char = after.chars().next();

    // Decimal numbers / dates / version numbers: `3.14`, `2026.12.06`, `v1.2`.
    if let Some(nc) = next_char
        && nc.is_ascii_digit()
    {
        return true;
    }
    if let (Some(pc), Some(nc)) = (prev_char, next_char)
        && pc.is_ascii_digit()
        && !nc.is_whitespace()
        && !is_closing_punct(nc)
    {
        return true;
    }

    // URLs / domains / emails without whitespace right after the dot.
    if is_inside_url_or_email(text, dot_byte) {
        return true;
    }
    if let Some(nc) = next_char
        && nc.is_ascii_alphabetic()
        && prev_char.is_some_and(|c| c.is_ascii_alphanumeric())
    {
        // Domain / filename like `report.pdf` or `example.com`.
        return true;
    }

    // Extract the word token immediately preceding the period.
    let word_start = before
        .rfind(|c: char| c.is_whitespace() || matches!(c, '(' | '[' | '"' | '\'' | '“' | '‘' | '/'))
        .map(|i| i + before[i..].chars().next().map_or(1, char::len_utf8))
        .unwrap_or(0);
    let word = &before[word_start..];
    let word_lower = word.to_ascii_lowercase();

    // Common English/academic abbreviations: `Dr.`, `Mr.`, `e.g.`, `Fig.`, `No.`, etc.
    if ABBREVIATIONS.contains(&word_lower.as_str()) {
        return true;
    }

    // Numbered list / clause prefix at the beginning of a sentence or line: `1.`, `12.`, `A.`, `가.`, `제1조.`
    let before_word = before[..word_start].trim();
    if before_word.is_empty() {
        let char_count = word.chars().count();
        if char_count <= 3
            && word
                .chars()
                .all(|c| c.is_ascii_digit() || c.is_ascii_uppercase() || ('가'..='하').contains(&c))
        {
            return true;
        }
        if word.starts_with('제') && (word.ends_with('조') || word.ends_with('항') || word.ends_with('장')) {
            return true;
        }
    }

    false
}

/// Splits `text` into trimmed sentences while preserving UTF-16 offsets inside `text`.
pub fn split_sentences(text: &str) -> Vec<SentenceSlice<'_>> {
    let mut out = Vec::new();
    if text.trim().is_empty() {
        return out;
    }

    // Precompute byte -> UTF-16 offset lookup on demand as we scan.
    let mut seg_start_byte = 0usize;
    let mut seg_start_u16 = 0usize;
    let mut cur_u16 = 0usize;

    let mut iter = text.char_indices().peekable();
    while let Some((byte_idx, ch)) = iter.next() {
        let ch_u16 = ch.len_utf16();
        let next_byte = byte_idx + ch.len_utf8();
        let next_u16 = cur_u16 + ch_u16;

        if ch == '\n' || ch == '\r' {
            push_trimmed_slice(text, seg_start_byte, byte_idx, seg_start_u16, &mut out);
            if ch == '\r' && iter.peek().is_some_and(|&(_, c)| c == '\n') {
                let (_, lf) = iter.next().unwrap();
                seg_start_byte = next_byte + lf.len_utf8();
                seg_start_u16 = next_u16 + lf.len_utf16();
                cur_u16 = seg_start_u16;
            } else {
                seg_start_byte = next_byte;
                seg_start_u16 = next_u16;
                cur_u16 = next_u16;
            }
            continue;
        }

        let is_sentence_end = match ch {
            '!' | '?' | '。' | '！' | '？' | '…' => true,
            '.' => !is_non_splitting_period(text, byte_idx),
            _ => false,
        };

        if is_sentence_end {
            let mut end_byte = next_byte;
            let mut end_u16 = next_u16;
            // Include immediately following repeated punctuation (`?!`, `!!`) and closing quotes/brackets.
            while let Some(&(pb, pch)) = iter.peek() {
                if matches!(pch, '!' | '?' | '.' | '…') || is_closing_punct(pch) {
                    iter.next();
                    end_byte = pb + pch.len_utf8();
                    end_u16 += pch.len_utf16();
                } else {
                    break;
                }
            }
            // Only split if followed by whitespace, end of string, or CJK sentence punctuation.
            let boundary_ok = match iter.peek() {
                None => true,
                Some(&(_, next_c)) => {
                    next_c.is_whitespace()
                        || matches!(ch, '。' | '！' | '？')
                        || is_cjk_or_hangul(next_c)
                }
            };
            if boundary_ok {
                push_trimmed_slice(text, seg_start_byte, end_byte, seg_start_u16, &mut out);
                seg_start_byte = end_byte;
                seg_start_u16 = end_u16;
            }
            cur_u16 = end_u16;
            continue;
        }

        cur_u16 = next_u16;
    }

    if seg_start_byte < text.len() {
        push_trimmed_slice(text, seg_start_byte, text.len(), seg_start_u16, &mut out);
    }
    out
}

fn is_cjk_or_hangul(ch: char) -> bool {
    let cp = ch as u32;
    (0xAC00..=0xD7A3).contains(&cp)
        || (0x4E00..=0x9FFF).contains(&cp)
        || (0x3040..=0x30FF).contains(&cp)
}

fn push_trimmed_slice<'a>(
    full: &'a str,
    raw_start: usize,
    raw_end: usize,
    raw_start_u16: usize,
    out: &mut Vec<SentenceSlice<'a>>,
) {
    if raw_start >= raw_end {
        return;
    }
    let slice = &full[raw_start..raw_end];
    let trimmed_start_rel = slice
        .char_indices()
        .find(|&(_, c)| !c.is_whitespace())
        .map(|(i, _)| i);
    let Some(lead_bytes) = trimmed_start_rel else {
        return;
    };
    let trimmed = slice[lead_bytes..].trim_end();
    if trimmed.is_empty() {
        return;
    }
    let lead_u16: usize = slice[..lead_bytes].chars().map(char::len_utf16).sum();
    let trimmed_u16: usize = trimmed.chars().map(char::len_utf16).sum();
    out.push(SentenceSlice {
        text: trimmed,
        u16_start: raw_start_u16 + lead_u16,
        u16_end: raw_start_u16 + lead_u16 + trimmed_u16,
    });
}

fn find_term_matches(
    ns: &NormalizedSentence,
    needle: &str,
    term_index: usize,
    whole_word: bool,
    out: &mut Vec<HighlightRange>,
) -> bool {
    if needle.is_empty() {
        return false;
    }
    let mut found = false;
    let mut search_from = 0usize;
    while search_from <= ns.norm.len() {
        let Some(rel) = ns.norm[search_from..].find(needle) else {
            break;
        };
        let match_start = search_from + rel;
        let match_end = match_start + needle.len();
        if !whole_word || ns.is_word_boundary(match_start, match_end) {
            if let Some((orig_start, orig_end)) = ns.orig_u16_span(match_start, match_end) {
                found = true;
                out.push(HighlightRange {
                    start: orig_start,
                    end: orig_end,
                    term_index,
                });
            }
        }
        // Advance by one UTF-8 char to support overlapping matches if any.
        let step = ns.norm[match_start..]
            .chars()
            .next()
            .map_or(1, char::len_utf8);
        search_from = match_start + step;
    }
    found
}

/// Deduplicates and removes overlapping highlight ranges so UI slicing is always monotonic.
fn clean_highlights(mut ranges: Vec<HighlightRange>) -> Vec<HighlightRange> {
    ranges.sort_by(|a, b| a.start.cmp(&b.start).then_with(|| b.end.cmp(&a.end)));
    let mut out: Vec<HighlightRange> = Vec::with_capacity(ranges.len());
    for r in ranges {
        if r.start >= r.end {
            continue;
        }
        if let Some(last) = out.last()
            && r.start < last.end
        {
            continue;
        }
        out.push(r);
    }
    out
}

/// Windows ultra-long unbroken sentences around the first highlight so the mobile card stays crisp
/// while recomputing exact UTF-16 highlight ranges inside the displayed snippet.
fn window_long_sentence(
    sentence: &str,
    highlights: Vec<HighlightRange>,
) -> (String, Vec<HighlightRange>) {
    let chars: Vec<(usize, char)> = sentence.char_indices().collect();
    if chars.len() <= LONG_SENTENCE_WINDOW_CHARS {
        return (sentence.to_string(), highlights);
    }
    let first_u16 = highlights.first().map_or(0, |h| h.start);
    let mut u16_pos = 0usize;
    let mut first_char_idx = 0usize;
    for (idx, &(_, ch)) in chars.iter().enumerate() {
        if u16_pos >= first_u16 {
            first_char_idx = idx;
            break;
        }
        u16_pos += ch.len_utf16();
    }
    let start_idx = first_char_idx.saturating_sub(CONTEXT_BEFORE_CHARS);
    let end_idx = (first_char_idx + CONTEXT_AFTER_CHARS).min(chars.len());
    let start_byte = chars[start_idx].0;
    let end_byte = if end_idx < chars.len() {
        chars[end_idx].0
    } else {
        sentence.len()
    };
    let prefix_dropped_u16: usize = chars[..start_idx].iter().map(|&(_, c)| c.len_utf16()).sum();
    let kept_u16: usize = chars[start_idx..end_idx]
        .iter()
        .map(|&(_, c)| c.len_utf16())
        .sum();

    let has_leading = start_idx > 0;
    let has_trailing = end_idx < chars.len();
    let lead_ellipsis_u16 = if has_leading { 1 } else { 0 }; // '…' is 1 UTF-16 unit

    let mut windowed = String::with_capacity(end_byte - start_byte + 8);
    if has_leading {
        windowed.push('…');
    }
    windowed.push_str(&sentence[start_byte..end_byte]);
    if has_trailing {
        windowed.push('…');
    }

    let shifted = highlights
        .into_iter()
        .filter_map(|h| {
            if h.end <= prefix_dropped_u16 || h.start >= prefix_dropped_u16 + kept_u16 {
                return None;
            }
            let s = h.start.saturating_sub(prefix_dropped_u16) + lead_ellipsis_u16;
            let e = (h.end.min(prefix_dropped_u16 + kept_u16) - prefix_dropped_u16)
                + lead_ellipsis_u16;
            (s < e).then_some(HighlightRange {
                start: s,
                end: e,
                term_index: h.term_index,
            })
        })
        .collect();
    (windowed, shifted)
}

fn build_location(
    locator: &BlockLocator,
    slice: &SentenceSlice<'_>,
    first_hl: &HighlightRange,
    matched_text: &str,
    occurrence: usize,
    section_occurrence: Option<usize>,
) -> (String, DocumentJumpTarget) {
    let query = matched_text.to_string();
    match locator {
        BlockLocator::Pdf { page } => (
            format!("p.{page}"),
            DocumentJumpTarget::Pdf {
                page: *page,
                query,
                char_start: Some(slice.u16_start + first_hl.start),
                char_end: Some(slice.u16_start + first_hl.end),
            },
        ),
        BlockLocator::Hwp {
            section,
            para,
            path,
            in_nested,
        } => {
            let label = if *section == 0 {
                format!("¶{}", para + 1)
            } else {
                format!("§{} · ¶{}", section + 1, para + 1)
            };
            // Paragraphs inside tables/textboxes do not share the outer paragraph's character
            // offsets; omit offset/length so the HWP editor locates the exact cell via `query`.
            let (offset, length) = if *in_nested {
                (None, None)
            } else {
                (
                    Some(slice.u16_start + first_hl.start),
                    Some(first_hl.end.saturating_sub(first_hl.start)),
                )
            };
            (
                label,
                DocumentJumpTarget::Hwp {
                    section: *section,
                    para: *para,
                    path: path.clone(),
                    query,
                    offset,
                    length,
                    section_occurrence,
                    occurrence: Some(occurrence),
                },
            )
        }
        BlockLocator::Docx { block_index } => (
            format!("¶{}", block_index + 1),
            DocumentJumpTarget::Docx {
                block_index: *block_index,
                query,
                occurrence: Some(occurrence),
            },
        ),
        BlockLocator::Sheet {
            sheet_index,
            sheet_name,
            row,
            col,
        } => {
            let cell = format!("{}{}", col_to_a1(*col), row + 1);
            let label = if sheet_name.is_empty() {
                cell
            } else {
                format!("{sheet_name}!{cell}")
            };
            (
                label,
                DocumentJumpTarget::Sheet {
                    sheet_index: *sheet_index,
                    sheet_name: sheet_name.clone(),
                    row: *row,
                    col: *col,
                    query,
                },
            )
        }
        BlockLocator::Pptx {
            slide_index,
            in_notes,
        } => {
            let label = if *in_notes {
                format!("Slide {} (Notes)", slide_index + 1)
            } else {
                format!("Slide {}", slide_index + 1)
            };
            (
                label,
                DocumentJumpTarget::Pptx {
                    slide_index: *slide_index,
                    in_notes: *in_notes,
                    query,
                },
            )
        }
        BlockLocator::Text {
            line_number,
            char_offset,
        } => (
            format!("L{line_number}"),
            DocumentJumpTarget::Text {
                line_number: *line_number,
                char_offset: char_offset + slice.u16_start + first_hl.start,
                char_length: first_hl.end.saturating_sub(first_hl.start),
                query,
            },
        ),
        BlockLocator::Html { block_index } => (
            format!("¶{}", block_index + 1),
            DocumentJumpTarget::Html {
                block_index: *block_index,
                query,
                occurrence: Some(occurrence),
            },
        ),
        BlockLocator::Epub {
            spine_index,
            char_offset,
        } => (
            format!("Ch.{}", spine_index + 1),
            DocumentJumpTarget::Epub {
                spine_index: *spine_index,
                char_offset: char_offset + slice.u16_start + first_hl.start,
                char_length: first_hl.end.saturating_sub(first_hl.start),
                query,
            },
        ),
        BlockLocator::Xmind {
            sheet_index,
            topic_id,
        } => (
            format!("Sheet {}", sheet_index + 1),
            DocumentJumpTarget::Xmind {
                sheet_index: *sheet_index,
                topic_id: topic_id.clone(),
                query,
            },
        ),
    }
}

fn slice_utf16(s: &str, start_u16: usize, end_u16: usize) -> String {
    let mut cur = 0usize;
    let mut out = String::new();
    for ch in s.chars() {
        let next = cur + ch.len_utf16();
        if next > start_u16 && cur < end_u16 {
            out.push(ch);
        }
        cur = next;
        if cur >= end_u16 {
            break;
        }
    }
    out
}

/// Fast UTF-8 scan confirming `text` contains only ASCII (`0x00..=0x7F`) and precomposed modern
/// Hangul syllables (`U+AC00..=U+D7A3`). Every character in these two ranges is invariant under
/// Unicode NFKC and has simple 1-to-1 case folding (ASCII only; Hangul is caseless), allowing a
/// zero-allocation raw prefilter with zero false negatives.
fn is_nfkc_identity_utf8(text: &str) -> bool {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if b < 0x80 {
            i += 1;
        } else if b == 0xEA {
            if i + 2 < bytes.len() && bytes[i + 1] >= 0xB0 {
                i += 3;
            } else {
                return false;
            }
        } else if b == 0xEB || b == 0xEC {
            if i + 2 < bytes.len() {
                i += 3;
            } else {
                return false;
            }
        } else if b == 0xED {
            // U+D7A3 is ED 9E A3; ED 9E A4.. starts Hangul Jamo Extended-B.
            if i + 2 < bytes.len()
                && (bytes[i + 1] < 0x9E || (bytes[i + 1] == 0x9E && bytes[i + 2] <= 0xA3))
            {
                i += 3;
            } else {
                return false;
            }
        } else {
            return false;
        }
    }
    true
}

fn contains_ascii_ci(haystack: &[u8], needle_lower: &[u8]) -> bool {
    if needle_lower.is_empty() {
        return true;
    }
    if needle_lower.len() > haystack.len() {
        return false;
    }
    let first = needle_lower[0];
    let first_upper = first.to_ascii_uppercase();
    let limit = haystack.len() - needle_lower.len();
    let mut i = 0;
    while i <= limit {
        let b = haystack[i];
        if b == first || b == first_upper {
            if haystack[i..i + needle_lower.len()]
                .iter()
                .zip(needle_lower.iter())
                .all(|(&h, &n)| h.to_ascii_lowercase() == n)
            {
                return true;
            }
        }
        i += 1;
    }
    false
}

/// Lossless fast-path check: returns `false` only when `text` is mathematically guaranteed not to
/// satisfy `query`, letting multi-megabyte documents skip per-sentence NFKC normalization.
fn block_may_match(text: &str, query: &CompiledQuery) -> bool {
    if !is_nfkc_identity_utf8(text) {
        return true;
    }
    let term_present = |needle: &str| -> bool {
        if !is_nfkc_identity_utf8(needle) {
            return true;
        }
        if query.ignore_whitespace {
            let Some(first_ch) = needle.chars().next() else {
                return true;
            };
            if first_ch.is_ascii() {
                let lo = (first_ch as u8).to_ascii_lowercase();
                let up = (first_ch as u8).to_ascii_uppercase();
                return text.as_bytes().iter().any(|&b| b == lo || b == up);
            }
            return text.contains(first_ch);
        }
        if query.case_sensitive {
            return text.contains(needle);
        }
        if needle.is_ascii() {
            return contains_ascii_ci(text.as_bytes(), needle.as_bytes());
        }
        if !needle.bytes().any(|b| b.is_ascii_alphabetic()) {
            return text.contains(needle);
        }
        true
    };

    match query.mode {
        SearchQueryMode::Or => query.norm_terms.iter().any(|t| term_present(t)),
        SearchQueryMode::And => query.norm_terms.iter().all(|t| term_present(t)),
    }
}

/// Counts non-overlapping case-insensitive occurrences of `needle_lower` inside `text`
/// (matching `findInRenderedText` in the mobile DOCX/HTML viewers).
fn count_non_overlapping_ci(text: &str, needle_lower: &str) -> usize {
    if needle_lower.is_empty() || text.is_empty() {
        return 0;
    }
    let hay = text.to_lowercase();
    let mut count = 0usize;
    let mut pos = 0usize;
    while pos <= hay.len() {
        let Some(rel) = hay[pos..].find(needle_lower) else {
            break;
        };
        count += 1;
        pos += rel + needle_lower.len();
    }
    count
}

/// Counts how many times `needle_lower` appears in `block_text` strictly before UTF-16 offset `limit_u16`.
fn count_ci_before_u16(block_text: &str, limit_u16: usize, needle_lower: &str) -> usize {
    if limit_u16 == 0 || needle_lower.is_empty() {
        return 0;
    }
    let mut cur_u16 = 0usize;
    let mut byte_end = block_text.len();
    for (byte_idx, ch) in block_text.char_indices() {
        if cur_u16 >= limit_u16 {
            byte_end = byte_idx;
            break;
        }
        cur_u16 += ch.len_utf16();
    }
    count_non_overlapping_ci(&block_text[..byte_end], needle_lower)
}

/// Incremental per-term document and HWP-section occurrence counter for DOCX/HTML/HWP jump targets.
/// Ensures `occurrence` and `section_occurrence` equal exact 0-based indices in the rendered
/// document even across OR multi-terms, duplicate matches in one sentence, or skipped sentences.
struct DocOccurrenceTracker<'a> {
    blocks: &'a [ExtractedBlock],
    /// Maps lowercased needle -> `(next_unscanned_block_idx, cumulative_count_before_that_block)`.
    cursors: std::collections::HashMap<String, (usize, usize)>,
    /// Maps `(section, lowercased_needle)` -> `(next_unscanned_block_idx, cumulative_count_in_section)`.
    hwp_section_cursors: std::collections::HashMap<(usize, String), (usize, usize)>,
}

impl<'a> DocOccurrenceTracker<'a> {
    fn new(blocks: &'a [ExtractedBlock]) -> Self {
        Self {
            blocks,
            cursors: std::collections::HashMap::new(),
            hwp_section_cursors: std::collections::HashMap::new(),
        }
    }

    fn occurrence_at(&mut self, block_idx: usize, block_u16_offset: usize, matched_exact: &str) -> usize {
        let needle_lower = matched_exact.to_lowercase();
        if needle_lower.is_empty() {
            return 0;
        }
        let (scanned, count) = self.cursors.entry(needle_lower.clone()).or_insert((0, 0));
        while *scanned < block_idx && *scanned < self.blocks.len() {
            *count += count_non_overlapping_ci(&self.blocks[*scanned].text, &needle_lower);
            *scanned += 1;
        }
        let in_current = self
            .blocks
            .get(block_idx)
            .map_or(0, |b| count_ci_before_u16(&b.text, block_u16_offset, &needle_lower));
        *count + in_current
    }

    fn hwp_section_occurrence_at(
        &mut self,
        section: usize,
        block_idx: usize,
        block_u16_offset: usize,
        matched_exact: &str,
    ) -> usize {
        let needle_lower = matched_exact.to_lowercase();
        if needle_lower.is_empty() {
            return 0;
        }
        let (scanned, count) = self
            .hwp_section_cursors
            .entry((section, needle_lower.clone()))
            .or_insert((0, 0));
        while *scanned < block_idx && *scanned < self.blocks.len() {
            if matches!(
                self.blocks[*scanned].locator,
                BlockLocator::Hwp { section: s, .. } if s == section
            ) {
                *count += count_non_overlapping_ci(&self.blocks[*scanned].text, &needle_lower);
            }
            *scanned += 1;
        }
        let in_current = self
            .blocks
            .get(block_idx)
            .map_or(0, |b| count_ci_before_u16(&b.text, block_u16_offset, &needle_lower));
        *count + in_current
    }
}

/// Matches a single block and appends hits to `hits`, updating `hit_seq`.
pub fn match_single_block(
    doc_id: &str,
    block: &ExtractedBlock,
    query: &CompiledQuery,
    hit_seq: &mut usize,
    hits: &mut Vec<SearchSentenceHit>,
) {
    match_single_block_inner(doc_id, block, None, None, query, hit_seq, hits);
}

fn match_single_block_inner(
    doc_id: &str,
    block: &ExtractedBlock,
    block_idx: Option<usize>,
    mut occ_tracker: Option<&mut DocOccurrenceTracker<'_>>,
    query: &CompiledQuery,
    hit_seq: &mut usize,
    hits: &mut Vec<SearchSentenceHit>,
) {
    if block.text.trim().is_empty() || !block_may_match(&block.text, query) {
        return;
    }
    let sentences = split_sentences(&block.text);
    for slice in sentences {
        if !block_may_match(slice.text, query) {
            continue;
        }
        let ns = build_normalized_map(
            slice.text,
            query.case_sensitive,
            query.ignore_whitespace,
        );
        // Check exclusions first.
        let mut excluded = false;
        for ex in &query.norm_excludes {
            let mut dummy = Vec::new();
            if find_term_matches(&ns, ex, 0, query.whole_word, &mut dummy) {
                excluded = true;
                break;
            }
        }
        if excluded {
            continue;
        }

        let mut ranges = Vec::new();
        let mut matched_term_count = 0usize;
        for (idx, needle) in query.norm_terms.iter().enumerate() {
            if find_term_matches(&ns, needle, idx, query.whole_word, &mut ranges) {
                matched_term_count += 1;
            } else if query.mode == SearchQueryMode::And {
                matched_term_count = 0;
                break;
            }
        }

        let passes = match query.mode {
            SearchQueryMode::Or => matched_term_count > 0,
            SearchQueryMode::And => matched_term_count == query.norm_terms.len(),
        };
        if !passes || ranges.is_empty() {
            continue;
        }

        let cleaned = clean_highlights(ranges);
        let Some(first_hl) = cleaned.first().cloned() else {
            continue;
        };
        let matched_exact = slice_utf16(slice.text, first_hl.start, first_hl.end);
        let (occurrence, section_occurrence) = match (&block.locator, block_idx, occ_tracker.as_deref_mut()) {
            (BlockLocator::Docx { .. } | BlockLocator::Html { .. }, Some(b_idx), Some(tracker)) => (
                tracker.occurrence_at(b_idx, slice.u16_start + first_hl.start, &matched_exact),
                None,
            ),
            (BlockLocator::Hwp { section, .. }, Some(b_idx), Some(tracker)) => (
                tracker.occurrence_at(b_idx, slice.u16_start + first_hl.start, &matched_exact),
                Some(tracker.hwp_section_occurrence_at(
                    *section,
                    b_idx,
                    slice.u16_start + first_hl.start,
                    &matched_exact,
                )),
            ),
            _ => (*hit_seq, None),
        };
        let (location_label, location) = build_location(
            &block.locator,
            &slice,
            &first_hl,
            &matched_exact,
            occurrence,
            section_occurrence,
        );
        let (display_sentence, display_highlights) = window_long_sentence(slice.text, cleaned);

        *hit_seq += 1;
        hits.push(SearchSentenceHit {
            hit_id: format!("{doc_id}:{}", *hit_seq),
            doc_id: doc_id.to_string(),
            sentence: display_sentence,
            highlights: display_highlights,
            location_label,
            location,
        });
    }
}

/// Runs `query` over a document's extracted blocks and returns every matching sentence hit.
pub fn match_blocks(
    doc_id: &str,
    blocks: &[ExtractedBlock],
    query: &CompiledQuery,
) -> Vec<SearchSentenceHit> {
    let never = std::sync::atomic::AtomicBool::new(false);
    match_blocks_cancellable(doc_id, blocks, query, &never).unwrap_or_default()
}

/// Runs `query` over a document's extracted blocks while honoring cooperative cancellation.
pub fn match_blocks_cancellable(
    doc_id: &str,
    blocks: &[ExtractedBlock],
    query: &CompiledQuery,
    cancelled: &std::sync::atomic::AtomicBool,
) -> Result<Vec<SearchSentenceHit>, ()> {
    let mut hits = Vec::new();
    let mut hit_seq = 0usize;
    let mut occ_tracker = DocOccurrenceTracker::new(blocks);

    for (idx, block) in blocks.iter().enumerate() {
        if (idx & 0xFF) == 0 && cancelled.load(std::sync::atomic::Ordering::Acquire) {
            return Err(());
        }
        match_single_block_inner(
            doc_id,
            block,
            Some(idx),
            Some(&mut occ_tracker),
            query,
            &mut hit_seq,
            &mut hits,
        );
    }

    Ok(hits)
}
