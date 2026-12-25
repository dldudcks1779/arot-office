//! Pure-Rust BIFF8 `.xls` (Excel 97–2003 OLE2) cell text extractor built directly on `cfb` and
//! `encoding_rs`, avoiding contention with the interactive spreadsheet engine.

use crate::search::types::{BlockLocator, ExtractOutcome, ExtractedBlock, SkipReason};
use encoding_rs::{BIG5, EUC_KR, Encoding, GB18030, SHIFT_JIS, WINDOWS_1252};
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

const REC_EOF: u16 = 0x000A;
const REC_FILEPASS: u16 = 0x002F;
const REC_CONTINUE: u16 = 0x003C;
const REC_CODEPAGE: u16 = 0x0042;
const REC_BOUNDSHEET: u16 = 0x0085;
const REC_MULRK: u16 = 0x00BD;
const REC_RSTRING: u16 = 0x00D6;
const REC_SST: u16 = 0x00FC;
const REC_LABELSST: u16 = 0x00FD;
const REC_FORMULA: u16 = 0x0006;
const REC_NUMBER: u16 = 0x0203;
const REC_LABEL: u16 = 0x0204;
const REC_STRING: u16 = 0x0207;
const REC_RK: u16 = 0x027E;
const REC_BOF: u16 = 0x0809;

fn encoding_for_codepage(cp: u16) -> &'static Encoding {
    match cp {
        949 => EUC_KR,
        932 => SHIFT_JIS,
        936 => GB18030,
        950 => BIG5,
        65001 => encoding_rs::UTF_8,
        _ => WINDOWS_1252,
    }
}

fn read_u16(b: &[u8], off: usize) -> Option<u16> {
    let s = b.get(off..off + 2)?;
    Some(u16::from_le_bytes([s[0], s[1]]))
}

fn read_u32(b: &[u8], off: usize) -> Option<u32> {
    let s = b.get(off..off + 4)?;
    Some(u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_f64(b: &[u8], off: usize) -> Option<f64> {
    let s = b.get(off..off + 8)?;
    Some(f64::from_le_bytes([
        s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7],
    ]))
}

fn decode_rk(rk: u32) -> f64 {
    let div100 = (rk & 0x01) != 0;
    let is_int = (rk & 0x02) != 0;
    let mut val = if is_int {
        ((rk as i32) >> 2) as f64
    } else {
        let bits = ((rk & 0xFFFF_FFFC) as u64) << 32;
        f64::from_bits(bits)
    };
    if div100 {
        val /= 100.0;
    }
    val
}

fn format_number(val: f64) -> Option<String> {
    if !val.is_finite() {
        return None;
    }
    if val.fract() == 0.0 && val.abs() < 9_007_199_254_740_992.0 {
        Some(format!("{}", val as i64))
    } else {
        Some(format!("{val}"))
    }
}

fn decode_biff8_short_string(data: &[u8], off: usize, cp: &'static Encoding) -> Option<String> {
    let cch = *data.get(off)? as usize;
    let flags = *data.get(off + 1)?;
    let is_utf16 = (flags & 0x01) != 0;
    let start = off + 2;
    if is_utf16 {
        let end = start.checked_add(cch * 2)?;
        let slice = data.get(start..end)?;
        let units = slice
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]));
        Some(char::decode_utf16(units).filter_map(Result::ok).collect())
    } else {
        let end = start.checked_add(cch)?;
        let slice = data.get(start..end)?;
        let (decoded, _) = cp.decode_without_bom_handling(slice);
        Some(decoded.into_owned())
    }
}

fn decode_biff8_long_string(data: &[u8], off: usize, cp: &'static Encoding) -> Option<String> {
    let cch = read_u16(data, off)? as usize;
    let flags = *data.get(off + 2)?;
    let is_utf16 = (flags & 0x01) != 0;
    let has_ext = (flags & 0x04) != 0;
    let has_rich = (flags & 0x08) != 0;
    let mut pos = off + 3;
    if has_rich {
        pos += 2;
    }
    if has_ext {
        pos += 4;
    }
    if is_utf16 {
        let end = pos.checked_add(cch * 2)?;
        let slice = data.get(pos..end)?;
        let units = slice
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]));
        Some(char::decode_utf16(units).filter_map(Result::ok).collect())
    } else {
        let end = pos.checked_add(cch)?;
        let slice = data.get(pos..end)?;
        let (decoded, _) = cp.decode_without_bom_handling(slice);
        Some(decoded.into_owned())
    }
}

/// Cursor over a BIFF8 `SST` record + its trailing `CONTINUE` chunks.
struct SstReader<'a> {
    chunks: Vec<&'a [u8]>,
    chunk_idx: usize,
    pos: usize,
}

impl<'a> SstReader<'a> {
    fn new(chunks: Vec<&'a [u8]>) -> Self {
        Self {
            chunks,
            chunk_idx: 0,
            pos: 0,
        }
    }

    fn remaining_in_chunk(&self) -> usize {
        self.chunks
            .get(self.chunk_idx)
            .map_or(0, |c| c.len().saturating_sub(self.pos))
    }

    fn advance_chunk_if_empty(&mut self) -> bool {
        while self.chunk_idx < self.chunks.len() && self.remaining_in_chunk() == 0 {
            self.chunk_idx += 1;
            self.pos = 0;
        }
        self.chunk_idx < self.chunks.len()
    }

    fn read_u8(&mut self) -> Option<u8> {
        if !self.advance_chunk_if_empty() {
            return None;
        }
        let b = self.chunks[self.chunk_idx][self.pos];
        self.pos += 1;
        Some(b)
    }

    fn read_u16(&mut self) -> Option<u16> {
        let b0 = self.read_u8()?;
        let b1 = self.read_u8()?;
        Some(u16::from_le_bytes([b0, b1]))
    }

    fn read_u32(&mut self) -> Option<u32> {
        let b0 = self.read_u8()?;
        let b1 = self.read_u8()?;
        let b2 = self.read_u8()?;
        let b3 = self.read_u8()?;
        Some(u32::from_le_bytes([b0, b1, b2, b3]))
    }

    fn skip_bytes(&mut self, mut count: usize) -> bool {
        while count > 0 {
            if !self.advance_chunk_if_empty() {
                return false;
            }
            let avail = self.remaining_in_chunk();
            let take = avail.min(count);
            self.pos += take;
            count -= take;
        }
        true
    }

    fn read_sst_string(&mut self, cp: &'static Encoding) -> Option<String> {
        let cch = self.read_u16()? as usize;
        let flags = self.read_u8()?;
        let mut is_utf16 = (flags & 0x01) != 0;
        let has_ext = (flags & 0x04) != 0;
        let has_rich = (flags & 0x08) != 0;
        let rt_runs = if has_rich { self.read_u16()? as usize } else { 0 };
        let ext_len = if has_ext { self.read_u32()? as usize } else { 0 };

        let mut remaining_chars = cch;
        let mut out = String::with_capacity(cch);

        while remaining_chars > 0 {
            if self.remaining_in_chunk() == 0 {
                // Stepping into a CONTINUE record mid-string starts with a 1-byte compression flag!
                self.chunk_idx += 1;
                self.pos = 0;
                if self.chunk_idx >= self.chunks.len() || self.chunks[self.chunk_idx].is_empty() {
                    break;
                }
                let cont_flag = self.chunks[self.chunk_idx][0];
                self.pos = 1;
                is_utf16 = (cont_flag & 0x01) != 0;
            }
            let avail = self.remaining_in_chunk();
            if is_utf16 {
                let take_chars = (avail / 2).min(remaining_chars);
                if take_chars == 0 {
                    // Edge case: 1 dangling byte before CONTINUE boundary.
                    self.pos = self.chunks[self.chunk_idx].len();
                    continue;
                }
                let slice = &self.chunks[self.chunk_idx][self.pos..self.pos + take_chars * 2];
                let units = slice
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]));
                for decoded in char::decode_utf16(units) {
                    if let Ok(ch) = decoded {
                        out.push(ch);
                    }
                }
                self.pos += take_chars * 2;
                remaining_chars -= take_chars;
            } else {
                let take_chars = avail.min(remaining_chars);
                let slice = &self.chunks[self.chunk_idx][self.pos..self.pos + take_chars];
                let (decoded, _) = cp.decode_without_bom_handling(slice);
                out.push_str(&decoded);
                self.pos += take_chars;
                remaining_chars -= take_chars;
            }
        }

        let trailing = rt_runs.saturating_mul(4).saturating_add(ext_len);
        if trailing > 0 {
            let _ = self.skip_bytes(trailing);
        }
        Some(out)
    }
}

pub fn extract_xls_file(path: &Path, cancelled: &AtomicBool) -> Result<ExtractOutcome, ()> {
    if cancelled.load(Ordering::Acquire) {
        return Err(());
    }
    let Ok(file) = File::open(path) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::ReadError));
    };
    let Ok(mut comp) = cfb::CompoundFile::open(BufReader::new(file)) else {
        return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt));
    };

    let workbook_stream = if comp.is_stream("/Workbook") {
        "/Workbook".to_string()
    } else if comp.is_stream("/WORKBOOK") {
        "/WORKBOOK".to_string()
    } else if comp.is_stream("/Book") {
        "/Book".to_string()
    } else {
        let mut found = None;
        for entry in comp.walk() {
            if entry.is_stream()
                && let Some(p) = entry.path().to_str()
            {
                let low = p.replace('\\', "/").to_ascii_lowercase();
                if low == "/workbook" || low == "workbook" || low == "/book" || low == "book" {
                    found = Some(p.replace('\\', "/"));
                    break;
                }
            }
        }
        match found {
            Some(p) => p,
            None => return Ok(ExtractOutcome::Skipped(SkipReason::Corrupt)),
        }
    };

    let mut data = Vec::new();
    if comp
        .open_stream(&workbook_stream)
        .and_then(|mut s| s.read_to_end(&mut data))
        .is_err()
    {
        return Ok(ExtractOutcome::Skipped(SkipReason::ReadError));
    }

    // Parse all top-level BIFF records into (offset, rec_id, payload_slice).
    let mut records: Vec<(usize, u16, &[u8])> = Vec::new();
    let mut pos = 0usize;
    while pos + 4 <= data.len() {
        let rec_id = u16::from_le_bytes([data[pos], data[pos + 1]]);
        let rec_len = u16::from_le_bytes([data[pos + 2], data[pos + 3]]) as usize;
        let body_start = pos + 4;
        let body_end = body_start.saturating_add(rec_len).min(data.len());
        records.push((pos, rec_id, &data[body_start..body_end]));
        pos = body_end;
    }

    let mut codepage = WINDOWS_1252;
    let mut sheets: Vec<(usize, String)> = Vec::new();
    let mut sst: Vec<String> = Vec::new();

    // Pass 1: workbook globals (until first EOF).
    let mut idx = 0usize;
    while idx < records.len() {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let (_, rec_id, body) = records[idx];
        match rec_id {
            REC_FILEPASS => return Ok(ExtractOutcome::Skipped(SkipReason::Encrypted)),
            REC_CODEPAGE => {
                if let Some(cp) = read_u16(body, 0) {
                    codepage = encoding_for_codepage(cp);
                }
            }
            REC_BOUNDSHEET => {
                if let Some(bof_pos) = read_u32(body, 0) {
                    let name = decode_biff8_short_string(body, 6, codepage)
                        .unwrap_or_else(|| format!("Sheet{}", sheets.len() + 1));
                    sheets.push((bof_pos as usize, name));
                }
            }
            REC_SST => {
                let unique_count = read_u32(body, 4).unwrap_or(0) as usize;
                let mut chunks: Vec<&[u8]> = vec![if body.len() > 8 { &body[8..] } else { &[] }];
                while idx + 1 < records.len() && records[idx + 1].1 == REC_CONTINUE {
                    idx += 1;
                    chunks.push(records[idx].2);
                }
                let mut reader = SstReader::new(chunks);
                sst.reserve(unique_count.min(65_536));
                for _ in 0..unique_count {
                    if cancelled.load(Ordering::Acquire) {
                        return Err(());
                    }
                    let Some(s) = reader.read_sst_string(codepage) else {
                        break;
                    };
                    sst.push(s);
                }
            }
            REC_EOF => break,
            _ => {}
        }
        idx += 1;
    }

    // Pass 2: worksheet substreams.
    let mut blocks = Vec::new();
    for (sheet_index, (bof_offset, sheet_name)) in sheets.iter().enumerate() {
        if cancelled.load(Ordering::Acquire) {
            return Err(());
        }
        let Some(mut r_idx) = records.iter().position(|&(off, _, _)| off == *bof_offset) else {
            continue;
        };
        let mut last_formula_pos: Option<(usize, usize)> = None;
        while r_idx < records.len() {
            if cancelled.load(Ordering::Acquire) {
                return Err(());
            }
            let (_, rec_id, body) = records[r_idx];
            r_idx += 1;
            match rec_id {
                REC_BOF => continue,
                REC_EOF => break,
                REC_LABELSST => {
                    if let (Some(r), Some(c), Some(s_idx)) = (
                        read_u16(body, 0),
                        read_u16(body, 2),
                        read_u32(body, 6),
                    ) && let Some(text) = sst.get(s_idx as usize)
                        && !text.trim().is_empty()
                    {
                        blocks.push(ExtractedBlock {
                            text: text.clone(),
                            locator: BlockLocator::Sheet {
                                sheet_index,
                                sheet_name: sheet_name.clone(),
                                row: r as usize,
                                col: c as usize,
                            },
                        });
                    }
                }
                REC_LABEL | REC_RSTRING => {
                    if let (Some(r), Some(c), Some(text)) = (
                        read_u16(body, 0),
                        read_u16(body, 2),
                        decode_biff8_long_string(body, 6, codepage),
                    ) && !text.trim().is_empty()
                    {
                        blocks.push(ExtractedBlock {
                            text,
                            locator: BlockLocator::Sheet {
                                sheet_index,
                                sheet_name: sheet_name.clone(),
                                row: r as usize,
                                col: c as usize,
                            },
                        });
                    }
                }
                REC_FORMULA => {
                    if let (Some(r), Some(c)) = (read_u16(body, 0), read_u16(body, 2)) {
                        last_formula_pos = Some((r as usize, c as usize));
                        // Cached numeric result if bytes 12..14 != 0xFFFF.
                        if read_u16(body, 12) != Some(0xFFFF)
                            && let Some(v) = read_f64(body, 6)
                            && let Some(text) = format_number(v)
                        {
                            blocks.push(ExtractedBlock {
                                text,
                                locator: BlockLocator::Sheet {
                                    sheet_index,
                                    sheet_name: sheet_name.clone(),
                                    row: r as usize,
                                    col: c as usize,
                                },
                            });
                        }
                    }
                }
                REC_STRING => {
                    if let (Some((r, c)), Some(text)) =
                        (last_formula_pos.take(), decode_biff8_long_string(body, 0, codepage))
                        && !text.trim().is_empty()
                    {
                        blocks.push(ExtractedBlock {
                            text,
                            locator: BlockLocator::Sheet {
                                sheet_index,
                                sheet_name: sheet_name.clone(),
                                row: r,
                                col: c,
                            },
                        });
                    }
                }
                REC_NUMBER => {
                    if let (Some(r), Some(c), Some(v)) = (
                        read_u16(body, 0),
                        read_u16(body, 2),
                        read_f64(body, 6),
                    ) && let Some(text) = format_number(v)
                    {
                        blocks.push(ExtractedBlock {
                            text,
                            locator: BlockLocator::Sheet {
                                sheet_index,
                                sheet_name: sheet_name.clone(),
                                row: r as usize,
                                col: c as usize,
                            },
                        });
                    }
                }
                REC_RK => {
                    if let (Some(r), Some(c), Some(rk)) = (
                        read_u16(body, 0),
                        read_u16(body, 2),
                        read_u32(body, 6),
                    ) && let Some(text) = format_number(decode_rk(rk))
                    {
                        blocks.push(ExtractedBlock {
                            text,
                            locator: BlockLocator::Sheet {
                                sheet_index,
                                sheet_name: sheet_name.clone(),
                                row: r as usize,
                                col: c as usize,
                            },
                        });
                    }
                }
                REC_MULRK => {
                    if let (Some(r), Some(first_c)) = (read_u16(body, 0), read_u16(body, 2))
                        && body.len() >= 6
                    {
                        let count = (body.len() - 6) / 6;
                        for k in 0..count {
                            let off = 4 + k * 6 + 2;
                            if let Some(rk) = read_u32(body, off)
                                && let Some(text) = format_number(decode_rk(rk))
                            {
                                blocks.push(ExtractedBlock {
                                    text,
                                    locator: BlockLocator::Sheet {
                                        sheet_index,
                                        sheet_name: sheet_name.clone(),
                                        row: r as usize,
                                        col: (first_c as usize) + k,
                                    },
                                });
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    }

    Ok(ExtractOutcome::Ok(blocks))
}
