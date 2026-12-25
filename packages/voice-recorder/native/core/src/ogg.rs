//! Ogg pages. A recording may end anywhere, so reading never trusts the bytes:
//! a page counts only when its checksum fits, and reading goes on at the next
//! page that does.

use std::io::{self, Read, Seek, SeekFrom};

const HEADER: usize = 27;
const MAX_PAGE: usize = HEADER + 255 + 255 * 255;
const CONTINUED: u8 = 1;
const FIRST: u8 = 2;
const LAST: u8 = 4;
/// This many false starts of a page with no whole one between them are not
/// damage but a file made to waste time.
const MAX_MISSES: u32 = 2_000;
/// The granule of a page on which no packet ends.
const NO_GRANULE: u64 = u64::MAX;

static CRC: [u32; 256] = {
    let mut table = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        let mut r = (i as u32) << 24;
        let mut bit = 0;
        while bit < 8 {
            r = if r & 0x8000_0000 != 0 {
                (r << 1) ^ 0x04c1_1db7
            } else {
                r << 1
            };
            bit += 1;
        }
        table[i] = r;
        i += 1;
    }
    table
};

fn crc(seed: u32, bytes: &[u8]) -> u32 {
    bytes
        .iter()
        .fold(seed, |r, b| (r << 8) ^ CRC[((r >> 24) as u8 ^ b) as usize])
}

/// How many entries of a page's table a packet of this size takes.
#[must_use]
pub fn lacing(len: usize) -> usize {
    len / 255 + 1
}

/// Where a page stands in its stream.
#[derive(Debug, Clone, Copy, Default)]
pub struct Place {
    pub serial: u32,
    pub sequence: u32,
    pub granule: u64,
    pub first: bool,
    pub last: bool,
}

/// Appends one page holding `packets` whole. Their [`lacing`] together must not
/// pass 255.
pub fn write_page<P: AsRef<[u8]>>(place: Place, packets: &[P], out: &mut Vec<u8>) {
    let start = out.len();
    out.extend_from_slice(b"OggS\0");
    out.push(if place.first { FIRST } else { 0 } | if place.last { LAST } else { 0 });
    out.extend_from_slice(&place.granule.to_le_bytes());
    out.extend_from_slice(&place.serial.to_le_bytes());
    out.extend_from_slice(&place.sequence.to_le_bytes());
    out.extend_from_slice(&[0; 4]);
    let table = out.len();
    out.push(0);
    for p in packets {
        let p = p.as_ref();
        out.resize(out.len() + p.len() / 255, 255);
        out.push((p.len() % 255) as u8);
    }
    out[table] = (out.len() - table - 1) as u8;
    for p in packets {
        out.extend_from_slice(p.as_ref());
    }
    let sum = crc(0, &out[start..]);
    out[start + 22..start + 26].copy_from_slice(&sum.to_le_bytes());
}

pub struct Page {
    /// Where the page lies in the file.
    pub start: u64,
    pub end: u64,
    pub serial: u32,
    pub sequence: u32,
    /// `None` when no packet ends here.
    pub granule: Option<u64>,
    pub first: bool,
    pub last: bool,
    /// The page begins in the middle of a packet.
    pub continued: bool,
    /// The whole page as it is in the file.
    pub bytes: Vec<u8>,
}

impl Page {
    /// The pieces of packets on this page, and whether each one ends here.
    pub fn packets(&self) -> impl Iterator<Item = (&[u8], bool)> {
        let count = self.bytes[26] as usize;
        let (table, body) = self.bytes[HEADER..].split_at(count);
        let mut body = body;
        let mut runs = table.iter().peekable();
        std::iter::from_fn(move || {
            runs.peek()?;
            let (mut size, mut ends) = (0usize, false);
            for n in runs.by_ref() {
                size += *n as usize;
                if *n < 255 {
                    ends = true;
                    break;
                }
            }
            let (packet, rest) = body.split_at(size);
            body = rest;
            Some((packet, ends))
        })
    }

    fn parse(bytes: &[u8], start: u64) -> Option<Page> {
        let head = bytes.get(..HEADER)?;
        if &head[..5] != b"OggS\0" {
            return None;
        }
        let table = bytes.get(HEADER..HEADER + head[26] as usize)?;
        let size = HEADER + table.len() + table.iter().map(|n| *n as usize).sum::<usize>();
        let page = bytes.get(..size)?;
        let u32_at =
            |i: usize| u32::from_le_bytes([page[i], page[i + 1], page[i + 2], page[i + 3]]);
        let sum = crc(crc(crc(0, &page[..22]), &[0; 4]), &page[26..]);
        if sum != u32_at(22) {
            return None;
        }
        let granule = u64::from(u32_at(6)) | u64::from(u32_at(10)) << 32;
        Some(Page {
            start,
            end: start + size as u64,
            serial: u32_at(14),
            sequence: u32_at(18),
            granule: (granule != NO_GRANULE).then_some(granule),
            first: page[5] & FIRST != 0,
            last: page[5] & LAST != 0,
            continued: page[5] & CONTINUED != 0,
            bytes: page.to_vec(),
        })
    }
}

/// Reads pages from anywhere in a file, holding two pages' worth at most.
pub struct Pages<R> {
    from: R,
    buf: Vec<u8>,
    /// Where `buf` begins in the file, and how far into it reading has come.
    base: u64,
    at: usize,
    misses: u32,
}

impl<R: Read + Seek> Pages<R> {
    pub fn new(from: R) -> io::Result<Self> {
        let mut pages = Self {
            from,
            buf: Vec::new(),
            base: 0,
            at: 0,
            misses: 0,
        };
        pages.jump(0)?;
        Ok(pages)
    }

    /// Goes on from this byte of the file.
    pub fn jump(&mut self, to: u64) -> io::Result<()> {
        self.base = self.from.seek(SeekFrom::Start(to))?;
        self.buf.clear();
        self.at = 0;
        self.misses = 0;
        Ok(())
    }

    pub fn end(&mut self) -> io::Result<u64> {
        let end = self.from.seek(SeekFrom::End(0))?;
        let at = self.base + self.at as u64;
        self.jump(at)?;
        Ok(end)
    }

    /// Tries to have `want` unread bytes ready.
    fn fill(&mut self, want: usize) -> io::Result<()> {
        if self.at > MAX_PAGE {
            self.buf.drain(..self.at);
            self.base += self.at as u64;
            self.at = 0;
        }
        while self.buf.len() - self.at < want {
            let have = self.buf.len();
            self.buf.resize(have + MAX_PAGE, 0);
            let got = self.from.read(&mut self.buf[have..]);
            self.buf.truncate(have + *got.as_ref().unwrap_or(&0));
            match got {
                Ok(0) => break,
                Ok(_) => {}
                Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
                Err(e) => return Err(e),
            }
        }
        Ok(())
    }

    /// The next whole page, past anything that is not one.
    pub fn next_page(&mut self) -> io::Result<Option<Page>> {
        while self.misses < MAX_MISSES {
            self.fill(HEADER)?;
            let left = &self.buf[self.at..];
            let Some(skip) = left.windows(4).position(|w| w == b"OggS") else {
                let ended = left.len() < HEADER;
                self.at = self.buf.len().saturating_sub(3).max(self.at);
                if ended {
                    return Ok(None);
                }
                continue;
            };
            self.at += skip;
            self.fill(MAX_PAGE)?;
            let start = self.base + self.at as u64;
            if let Some(page) = Page::parse(&self.buf[self.at..], start) {
                self.at += page.bytes.len();
                self.misses = 0;
                return Ok(Some(page));
            }
            self.at += 4;
            self.misses += 1;
        }
        Ok(None)
    }

    /// The last whole page on which a packet ends. Looks from the back.
    pub fn last(&mut self) -> io::Result<Option<Page>> {
        let len = self.end()?;
        let mut reach = 2 * MAX_PAGE as u64;
        loop {
            let from = len.saturating_sub(reach);
            self.jump(from)?;
            let mut found = None;
            while let Some(page) = self.next_page()? {
                if page.granule.is_some() {
                    found = Some(page);
                }
            }
            if found.is_some() || from == 0 {
                return Ok(found);
            }
            reach *= 4;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn sample() -> (Vec<u8>, Vec<Vec<u8>>) {
        let packets: Vec<Vec<u8>> = [0usize, 1, 254, 255, 256, 510, 1275]
            .iter()
            .map(|n| (0..*n).map(|i| i as u8).collect())
            .collect();
        let mut out = Vec::new();
        for (i, two) in packets.chunks(2).enumerate() {
            let place = Place {
                serial: 7,
                sequence: i as u32,
                granule: i as u64 * 960,
                first: i == 0,
                last: i == 3,
            };
            write_page(place, two, &mut out);
        }
        (out, packets)
    }

    #[test]
    fn another_reader_reads_our_pages() {
        let (bytes, packets) = sample();
        let mut theirs = ::ogg::PacketReader::new(Cursor::new(&bytes));
        for p in &packets {
            assert_eq!(&theirs.read_packet().unwrap().unwrap().data, p);
        }
        assert!(theirs.read_packet().unwrap().is_none());
        let mut ours = Pages::new(Cursor::new(&bytes)).unwrap();
        let mut got = Vec::new();
        while let Some(page) = ours.next_page().unwrap() {
            got.extend(page.packets().map(|(p, ends)| {
                assert!(ends);
                p.to_vec()
            }));
        }
        assert_eq!(got, packets);
    }

    #[test]
    fn damage_costs_only_the_pages_it_touches() {
        let (bytes, _) = sample();
        let count = |b: &[u8]| {
            let mut p = Pages::new(Cursor::new(b)).unwrap();
            let mut n = 0;
            while p.next_page().unwrap().is_some() {
                n += 1;
            }
            n
        };
        assert_eq!(count(&bytes), 4);
        for i in 0..bytes.len() {
            let mut b = bytes.clone();
            b[i] ^= 0x40;
            assert_eq!(count(&b), 3, "byte {i}");
        }
        let mut junk = b"OggOggS".repeat(9);
        junk.extend(&bytes);
        junk.extend(b"OggS\0\0 and so on, long enough for a page header");
        assert_eq!(count(&junk), 4);
    }

    #[test]
    fn the_last_page_is_found_behind_a_long_damaged_tail() {
        let (mut bytes, _) = sample();
        let end = bytes.len() as u64;
        bytes.extend(vec![0u8; 700_000]);
        let mut p = Pages::new(Cursor::new(&bytes)).unwrap();
        assert_eq!(p.last().unwrap().unwrap().end, end);
    }
}
