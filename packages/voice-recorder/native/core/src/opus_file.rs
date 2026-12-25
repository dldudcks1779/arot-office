//! Ogg Opus: the writer a recording goes through, and a reader that takes any
//! file, finished or not.
//!
//! A position in the file ("raw") counts samples of [`RATE`] from the first
//! packet. The first `pre_skip` of them come from the encoder's own delay and
//! are not sound.

use std::io::{Read, Seek, Write};

use crate::codec::{self, Decoder, Encoder, FRAME};
use crate::formats::Sound;
use crate::ogg::{self, Page, Pages, Place};
use crate::{Error, RATE, Result};

/// Packets on a page: half a second. What a page holds is what a crash of the
/// program can cost.
const PER_PAGE: usize = 25;
/// Decoded before a place that is jumped to, so the decoder has settled.
pub(crate) const SETTLE: u64 = RATE as u64 / 5;

/// Turns sound into the bytes of an Ogg Opus file. It writes nothing itself:
/// finished pages collect in `out` for the caller to take.
pub struct OpusWriter {
    encoder: Encoder,
    pre_skip: u16,
    serial: u32,
    sequence: u32,
    frame: Vec<f32>,
    packets: Vec<Vec<u8>>,
    /// Samples that went in, and samples the packets hold.
    taken: u64,
    encoded: u64,
    pub out: Vec<u8>,
}

impl OpusWriter {
    pub fn new(serial: u32, complexity: i32) -> Result<Self> {
        let mut encoder = Encoder::new(complexity)?;
        let pre_skip = encoder.delay();
        Ok(Self {
            encoder,
            pre_skip,
            serial,
            sequence: 2,
            frame: Vec::with_capacity(FRAME),
            packets: Vec::with_capacity(PER_PAGE),
            taken: 0,
            encoded: 0,
            out: head_pages(serial, pre_skip),
        })
    }

    /// How many samples went in.
    #[must_use]
    pub fn samples(&self) -> u64 {
        self.taken
    }

    pub fn push(&mut self, mut x: &[f32]) -> Result<()> {
        self.taken += x.len() as u64;
        while !x.is_empty() {
            let (now, later) = x.split_at(x.len().min(FRAME - self.frame.len()));
            self.frame.extend_from_slice(now);
            x = later;
            if self.frame.len() == FRAME {
                self.encode()?;
                if self.packets.len() == PER_PAGE {
                    self.flush();
                }
            }
        }
        Ok(())
    }

    fn encode(&mut self) -> Result<()> {
        let packet = self.encoder.encode(&self.frame);
        self.frame.clear();
        self.encoded += FRAME as u64;
        self.packets.push(packet?);
        Ok(())
    }

    /// Hands out the packets so far as a page, before a break of unknown
    /// length. Up to one packet of sound is still held back.
    pub fn flush(&mut self) {
        if !self.packets.is_empty() {
            self.page(self.encoded, false);
        }
    }

    /// Ends the file at exactly the samples that went in.
    pub fn finish(&mut self) -> Result<()> {
        let end = u64::from(self.pre_skip) + self.taken;
        while self.encoded < end {
            self.frame.resize(FRAME, 0.0);
            self.encode()?;
        }
        self.page(end, true);
        Ok(())
    }

    fn page(&mut self, granule: u64, last: bool) {
        let place = Place {
            serial: self.serial,
            sequence: self.sequence,
            granule,
            first: false,
            last,
        };
        ogg::write_page(place, &self.packets, &mut self.out);
        self.packets.clear();
        self.sequence += 1;
    }
}

/// The first two pages of a file of [`OpusWriter`]: `OpusHead` and `OpusTags`.
fn head_pages(serial: u32, pre_skip: u16) -> Vec<u8> {
    let mut head = b"OpusHead\x01\x01".to_vec();
    head.extend_from_slice(&pre_skip.to_le_bytes());
    head.extend_from_slice(&RATE.to_le_bytes());
    head.extend_from_slice(&[0, 0, 0]);
    let library = codec::library().as_bytes();
    let mut tags = b"OpusTags".to_vec();
    tags.extend_from_slice(&(library.len() as u32).to_le_bytes());
    tags.extend_from_slice(library);
    tags.extend_from_slice(&0u32.to_le_bytes());
    let mut out = Vec::new();
    for (sequence, packet) in [head, tags].into_iter().enumerate() {
        let place = Place {
            serial,
            sequence: sequence as u32,
            first: sequence == 0,
            ..Place::default()
        };
        ogg::write_page(place, &[packet], &mut out);
    }
    out
}

/// The `OpusHead` packet, which WebM carries as well.
#[derive(Debug, Clone, Copy)]
pub struct Head {
    pub channels: u32,
    pub pre_skip: u64,
    pub gain: i16,
}

impl Head {
    pub fn parse(packet: &[u8]) -> Result<Head> {
        if packet.len() < 19 || !packet.starts_with(b"OpusHead") || packet[8] > 15 {
            return Err(Error::Damaged);
        }
        // More than two channels need a decoder of several streams.
        if packet[18] != 0 && packet[9] > 2 || packet[9] == 0 {
            return Err(Error::Unsupported);
        }
        Ok(Head {
            channels: u32::from(packet[9]),
            pre_skip: u64::from(u16::from_le_bytes([packet[10], packet[11]])),
            gain: i16::from_le_bytes([packet[16], packet[17]]),
        })
    }
}

/// One stream of a file. Files made by joining others hold several in a row.
struct Link {
    serial: u32,
    head: Head,
    /// Where its sound pages begin.
    audio: u64,
    /// The granule its sound starts from. Not zero in a cut live stream.
    origin: u64,
    /// The raw position of its end.
    end: u64,
}

impl Link {
    fn raw(&self, page: &Page) -> Option<u64> {
        Some(page.granule?.saturating_sub(self.origin).min(self.end))
    }

    fn samples(&self) -> u64 {
        self.end.saturating_sub(self.head.pre_skip)
    }
}

fn duration(page: &Page) -> u64 {
    let ended = page.packets().filter(|(_, ends)| *ends);
    ended.map(|(p, _)| codec::packet_samples(p)).sum()
}

/// What the first sound page says about where the stream starts.
fn origin(page: &Page, head_sequence: u32) -> u64 {
    // Tags of ordinary size take one page. If the page after them is missing,
    // the stream still starts at zero and the hole is filled.
    let follows = page.sequence <= head_sequence + 2;
    match page.granule {
        Some(granule) if follows && !page.last => granule.saturating_sub(duration(page)),
        _ => 0,
    }
}

fn find_links<R: Read + Seek>(pages: &mut Pages<R>) -> Result<Vec<Link>> {
    pages.jump(0)?;
    let mut links: Vec<Link> = Vec::new();
    let mut opened: Option<(u32, u32, Head)> = None;
    let mut tags = false;
    while let Some(page) = pages.next_page()? {
        if page.first {
            let Some((packet, _)) = page.packets().next() else {
                continue;
            };
            if packet.starts_with(b"OpusHead") && opened.is_none() {
                opened = Some((page.serial, page.sequence, Head::parse(packet)?));
                tags = false;
            }
            continue;
        }
        if let Some((serial, sequence, head)) = opened {
            if page.serial != serial {
                continue;
            }
            // The tags may be long; they end where a packet ends.
            if !tags {
                tags = page.packets().any(|(_, ends)| ends);
                continue;
            }
            links.push(Link {
                serial,
                head,
                audio: page.start,
                origin: origin(&page, sequence),
                end: 0,
            });
            opened = None;
            // The usual file holds one stream, and its end says the rest.
            if links.len() == 1 {
                let here = page.start;
                let last = pages.last()?;
                if let Some(last) = last.filter(|p| p.serial == serial) {
                    let link = &mut links[0];
                    link.end = last.granule.unwrap_or(0).saturating_sub(link.origin);
                    return Ok(links);
                }
                pages.jump(here)?;
            }
        }
        if let Some(link) = links.last_mut().filter(|l| l.serial == page.serial) {
            let raw = page.granule.unwrap_or(0).saturating_sub(link.origin);
            link.end = link.end.max(raw);
        }
    }
    Ok(links)
}

pub struct OpusFile<R> {
    pages: Pages<R>,
    links: Vec<Link>,
    rate: u32,
    /// The stream being read, the raw position in it, and its decoder.
    link: usize,
    raw: u64,
    decoder: Decoder,
    /// The start of a packet whose rest is on the next page.
    half: Vec<u8>,
    ended: bool,
}

impl<R: Read + Seek> OpusFile<R> {
    /// `rate` is what comes out: 8, 12, 16, 24 or 48 kHz.
    pub fn open(from: R, rate: u32) -> Result<Self> {
        let mut pages = Pages::new(from)?;
        let links = find_links(&mut pages)?;
        let Some(first) = links.first() else {
            return Err(Error::Damaged);
        };
        let decoder = Decoder::new(rate, first.head.gain)?;
        let mut file = Self {
            pages,
            links,
            rate,
            link: 0,
            raw: 0,
            decoder,
            half: Vec::new(),
            ended: false,
        };
        file.start_link(0)?;
        Ok(file)
    }

    /// The exact length in samples of [`RATE`].
    #[must_use]
    pub fn samples(&self) -> u64 {
        let all = self.links.iter().map(Link::samples);
        all.fold(0, u64::saturating_add)
    }

    fn start_link(&mut self, link: usize) -> Result<()> {
        self.link = link;
        self.raw = 0;
        self.half.clear();
        let Some(l) = self.links.get(link) else {
            self.ended = true;
            return Ok(());
        };
        self.ended = false;
        self.decoder = Decoder::new(self.rate, l.head.gain)?;
        self.pages.jump(l.audio)?;
        Ok(())
    }

    /// Samples at the output rate up to a position of [`RATE`].
    fn out(&self, samples: u64) -> u64 {
        samples.div_ceil(u64::from(RATE / self.rate))
    }

    fn out_len(&self, link: &Link) -> u64 {
        self.out(link.end)
            .saturating_sub(self.out(link.head.pre_skip))
    }

    /// Passes on what lies between the stream's start and end.
    fn give(&mut self, len: u64, sound: Option<usize>, out: &mut Vec<f32>) {
        let Some(link) = self.links.get(self.link) else {
            return;
        };
        let skip = link.head.pre_skip;
        let from = self.raw.max(skip).min(link.end);
        let to = (self.raw + len).max(skip).min(link.end);
        let here = self.out(self.raw);
        let a = self.out(from).saturating_sub(here);
        let b = self.out(to).saturating_sub(here);
        let wanted = (b - a) as usize;
        match sound {
            // Holes keep their length, so what follows stays on time.
            None => out.resize(out.len() + wanted, 0.0),
            Some(start) => {
                out.drain(start..(start + a as usize).min(out.len()));
                out.truncate(start + wanted);
            }
        }
        self.raw += len;
    }

    fn packet(&mut self, packet: &[u8], out: &mut Vec<f32>) {
        let len = codec::packet_samples(packet);
        let start = out.len();
        match self.decoder.decode(packet) {
            Ok(x) => {
                out.extend_from_slice(x);
                self.give(len, Some(start), out);
            }
            Err(_) => self.give(len, None, out),
        }
    }
}

impl<R: Read + Seek + Send> Sound for OpusFile<R> {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn channels(&self) -> u32 {
        self.links.first().map_or(1, |l| l.head.channels)
    }

    fn length(&self) -> Option<u64> {
        let all = self.links.iter().map(|l| self.out_len(l));
        Some(all.fold(0, u64::saturating_add))
    }

    fn seek(&mut self, to: u64) -> Result<u64> {
        // Files of several streams are read from the start of the right one.
        let mut before = 0;
        let mut link = 0;
        while link + 1 < self.links.len() {
            let len = self.out_len(&self.links[link]);
            if to < before + len {
                break;
            }
            before += len;
            link += 1;
        }
        self.start_link(link)?;
        let Some(l) = self.links.get(link) else {
            return Ok(before);
        };
        let inside = (to - before).saturating_mul(u64::from(RATE / self.rate));
        let goal = (inside + l.head.pre_skip).saturating_sub(SETTLE);
        if self.links.len() > 1 || goal < u64::from(RATE) {
            return Ok(before);
        }
        // The last page that ends before the goal: halve the bytes, then walk.
        let (mut low, mut raw) = (l.audio, 0);
        let mut high = self.pages.end()?;
        while high.saturating_sub(low) > 1 << 16 {
            let middle = low + (high - low) / 2;
            self.pages.jump(middle)?;
            let mut found = None;
            while let Some(page) = self.pages.next_page()? {
                if page.serial == l.serial && page.granule.is_some() {
                    found = l.raw(&page).map(|r| (page.start, page.end, r));
                    break;
                }
            }
            match found {
                Some((start, end, r)) if r <= goal && start < high => (low, raw) = (end, r),
                _ => high = middle,
            }
        }
        self.pages.jump(low)?;
        while let Some(page) = self.pages.next_page()? {
            match l.raw(&page) {
                Some(r) if page.serial == l.serial && r > goal => break,
                Some(r) if page.serial == l.serial => (low, raw) = (page.end, r),
                _ => {}
            }
        }
        self.pages.jump(low)?;
        self.raw = raw;
        let skip = self.out(l.head.pre_skip);
        Ok(before + self.out(raw).saturating_sub(skip))
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        if self.ended {
            return Ok(false);
        }
        let Some((serial, end)) = self.links.get(self.link).map(|l| (l.serial, l.end)) else {
            return Ok(false);
        };
        let page = self.pages.next_page()?;
        // A file of several streams: the next one begins at its own pages.
        let next = self.links.get(self.link + 1).map(|l| l.audio);
        let Some(page) = page.filter(|p| next.is_none_or(|n| p.start < n)) else {
            let left = end.saturating_sub(self.raw);
            self.give(left, None, out);
            self.start_link(self.link + 1)?;
            return Ok(!self.ended || !out.is_empty());
        };
        if page.serial != serial {
            return Ok(true);
        }
        let mut whole: Vec<Vec<u8>> = Vec::new();
        for (i, (piece, ends)) in page.packets().enumerate() {
            let goes_on = i == 0 && page.continued;
            if goes_on && self.half.is_empty() {
                // Its start was on a page that is gone.
                continue;
            }
            if !goes_on {
                self.half.clear();
            }
            self.half.extend_from_slice(piece);
            if ends {
                whole.push(std::mem::take(&mut self.half));
            }
        }
        let len: u64 = whole.iter().map(|p| codec::packet_samples(p)).sum();
        let until = self.links.get(self.link).and_then(|l| l.raw(&page));
        if let Some(hole) = until.and_then(|u| u.checked_sub(self.raw + len)) {
            self.give(hole, None, out);
        }
        for packet in whole {
            self.packet(&packet, out);
        }
        Ok(true)
    }
}

/// What a sound file holds after a crash.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Measured {
    /// Length in samples of [`RATE`].
    pub samples: u64,
    /// Where the last whole page ends. Bytes after it are half a page.
    pub bytes: u64,
}

/// The exact length of a file made by [`OpusWriter`], from its last whole page.
pub fn measure<R: Read + Seek>(from: R) -> Result<Measured> {
    let mut pages = Pages::new(from)?;
    let links = find_links(&mut pages)?;
    let last = pages.last()?.ok_or(Error::Damaged)?;
    Ok(Measured {
        samples: (links.iter().map(Link::samples)).fold(0, u64::saturating_add),
        bytes: last.end,
    })
}

/// Writes a file made by [`OpusWriter`] whose head is lost anew: the head as the
/// writer writes it, then every whole page that is left, numbered on from it.
/// Where pages are lost, pages of silence take their place, so that the sound
/// after them stays where it was for every player.
///
/// Fails with [`Error::Unsupported`] when the file has a head, and with
/// [`Error::Damaged`] when no page is left that the writer could have written.
pub fn mend<R: Read + Seek, W: Write>(from: R, to: &mut W) -> Result<()> {
    let mut pages = Pages::new(from)?;
    // The stream, the next page's number, and the raw position written up to.
    let mut written: Option<(u32, u32, u64)> = None;
    let mut silence = Vec::new();
    let mut bytes = Vec::new();
    while let Some(page) = pages.next_page()? {
        if page.first {
            return Err(Error::Unsupported);
        }
        let packets: Vec<&[u8]> = page.packets().map(|(p, _)| p).collect();
        let (Some(first), Some(granule)) = (packets.first(), page.granule) else {
            continue;
        };
        if page.sequence < 2 || first.starts_with(b"OpusTags") {
            continue;
        }
        // Whole packets of 20 ms of one channel, as the writer writes them.
        let whole = !page.continued && page.packets().all(|(_, ends)| ends);
        let ours = |p: &&[u8]| codec::packet_samples(p) == FRAME as u64 && p[0] & 4 == 0;
        let (serial, mut sequence, mut raw) = match written {
            None if whole && packets.iter().all(ours) => {
                let mut encoder = codec::Encoder::new(0)?;
                to.write_all(&head_pages(page.serial, encoder.delay()))?;
                silence = encoder.encode(&[0.0; FRAME])?;
                (page.serial, 2, 0)
            }
            Some(at) if at.0 == page.serial && whole => at,
            _ => continue,
        };
        let held = packets.len() as u64 * FRAME as u64;
        // The last page says less: its sound ends before its last packet does.
        let start = granule.saturating_sub(held).div_ceil(FRAME as u64) * FRAME as u64;
        if start < raw {
            continue;
        }
        while raw < start {
            let n = ((start - raw) / FRAME as u64).min(PER_PAGE as u64);
            raw += n * FRAME as u64;
            let quiet = vec![silence.as_slice(); n as usize];
            ogg::write_page(place(serial, sequence, raw, false), &quiet, &mut bytes);
            to.write_all(&bytes)?;
            bytes.clear();
            sequence += 1;
        }
        ogg::write_page(
            place(serial, sequence, granule, page.last),
            &packets,
            &mut bytes,
        );
        to.write_all(&bytes)?;
        bytes.clear();
        written = Some((serial, sequence + 1, start + held));
    }
    if written.is_none() {
        return Err(Error::Damaged);
    }
    Ok(())
}

fn place(serial: u32, sequence: u32, granule: u64, last: bool) -> Place {
    Place {
        serial,
        sequence,
        granule,
        first: false,
        last,
    }
}

/// Copies a file made by [`OpusWriter`] up to `keep` samples. Packets are
/// copied as they are; the last page says where the sound ends, so the cut is
/// exact to the sample.
pub fn cut<R: Read + Seek, W: Write>(from: R, keep: u64, to: &mut W) -> Result<()> {
    let mut pages = Pages::new(from)?;
    let links = find_links(&mut pages)?;
    let [link] = links.as_slice() else {
        return Err(Error::Unsupported);
    };
    let end = link.head.pre_skip + keep;
    pages.jump(0)?;
    let mut raw = 0;
    while let Some(page) = pages.next_page()? {
        if page.start >= link.audio && page.serial == link.serial {
            let until = link.raw(&page).unwrap_or(raw);
            if until >= end || page.last {
                if page.continued || page.packets().any(|(_, ends)| !ends) {
                    return Err(Error::Unsupported);
                }
                // Where this page starts, also when pages before it are lost.
                raw = raw.max(until.saturating_sub(duration(&page)));
                let mut packets = Vec::new();
                for (p, _) in page.packets() {
                    if raw >= end && !packets.is_empty() {
                        break;
                    }
                    raw += codec::packet_samples(p);
                    packets.push(p.to_vec());
                }
                let place = Place {
                    serial: page.serial,
                    sequence: page.sequence,
                    granule: link.origin + end.min(until),
                    first: false,
                    last: true,
                };
                let mut bytes = Vec::new();
                ogg::write_page(place, &packets, &mut bytes);
                to.write_all(&bytes)?;
                return Ok(());
            }
            raw = until;
        }
        to.write_all(&page.bytes)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    /// A voice-like tone that is different everywhere, so a shift shows.
    pub fn speechlike(n: usize) -> Vec<f32> {
        let mut phase = 0f64;
        (0..n)
            .map(|i| {
                let t = i as f64 / 48_000.0;
                let hz = 140.0 + 60.0 * (t * 2.1).sin() + 25.0 * (t * 0.37).sin();
                phase += hz / 48_000.0 * std::f64::consts::TAU;
                let loud = 0.55 + 0.45 * (t * 7.3).sin();
                let tone: f64 = (1..9)
                    .map(|k| (phase * f64::from(k)).sin() / f64::from(k))
                    .sum();
                (tone * loud * 0.25) as f32
            })
            .collect()
    }

    pub fn encode(x: &[f32]) -> Vec<u8> {
        let mut w = OpusWriter::new(1, 5).unwrap();
        for c in x.chunks(777) {
            w.push(c).unwrap();
        }
        w.finish().unwrap();
        w.out
    }

    fn decode(bytes: &[u8], rate: u32) -> Vec<f32> {
        let mut f = OpusFile::open(Cursor::new(bytes), rate).unwrap();
        let mut out = Vec::new();
        while f.read(&mut out).unwrap() {}
        assert_eq!(out.len() as u64, f.length().unwrap());
        out
    }

    fn snr(a: &[f32], b: &[f32]) -> f64 {
        let (mut s, mut e) = (0f64, 1e-12);
        for (x, y) in a.iter().zip(b) {
            s += f64::from(*x).powi(2);
            e += f64::from(x - y).powi(2);
        }
        10.0 * (s / e).log10()
    }

    #[test]
    fn comes_back_with_the_same_length_at_the_same_place() {
        for n in [0usize, 1, 311, 312, 960, 961, 24_000, 24_001, 130_123] {
            let x = speechlike(n);
            let bytes = encode(&x);
            let y = decode(&bytes, 48_000);
            assert_eq!(y.len(), n);
            assert_eq!(decode(&bytes, 16_000).len(), n.div_ceil(3));
            assert_eq!(measure(Cursor::new(&bytes)).unwrap().samples, n as u64);
            if n > 20_000 {
                let here = snr(&x[9600..], &y[9600..]);
                assert!(here > snr(&x[9600..], &y[9624..]));
                assert!(here > snr(&x[9624..], &y[9600..]));
            }
        }
    }

    #[test]
    fn another_reader_reads_it() {
        let x = speechlike(100_000);
        let bytes = encode(&x);
        let mut theirs = ::ogg::PacketReader::new(Cursor::new(&bytes));
        let (mut n, mut last) = (0, 0);
        while let Some(p) = theirs.read_packet().unwrap() {
            last = p.absgp_page();
            n += 1;
        }
        assert_eq!(last, 312 + 100_000);
        assert_eq!(n, 2 + (100_312usize).div_ceil(960));
    }

    #[test]
    fn opens_wherever_it_was_cut_off() {
        let bytes = encode(&speechlike(48_000 * 3));
        let whole = decode(&bytes, 48_000);
        let mut longest = 0;
        for end in 0..bytes.len() {
            let part = &bytes[..end];
            let Ok(m) = measure(Cursor::new(part)) else {
                assert!(longest == 0, "stopped opening at {end}");
                continue;
            };
            assert!(m.samples >= longest && m.bytes <= end as u64);
            if m.samples > longest {
                longest = m.samples;
                let y = decode(part, 48_000);
                assert_eq!(y.len() as u64, m.samples);
                assert_eq!(y, whole[..y.len()]);
            }
        }
        // Everything but the last page, which the loop never sees whole.
        assert_eq!(longest, 48_000 * 3 - 312);
    }

    #[test]
    fn a_lost_page_leaves_a_hole_and_not_a_shift() {
        let x = speechlike(48_000 * 4);
        let bytes = encode(&x);
        let whole = decode(&bytes, 48_000);
        let mut pages = Pages::new(Cursor::new(&bytes)).unwrap();
        let mut starts = Vec::new();
        while let Some(p) = pages.next_page().unwrap() {
            starts.push((p.start as usize, p.end as usize));
        }
        for lost in 2..starts.len() - 1 {
            let mut broken = bytes.clone();
            broken[starts[lost].0 + 40] ^= 1;
            let y = decode(&broken, 48_000);
            assert_eq!(y.len(), whole.len());
            let after = (lost - 1) * 24_000 + 19_200;
            if after + 9_600 < y.len() {
                let same = snr(&whole[after..], &y[after..]);
                assert!(same > 10.0, "page {lost}: {same}");
                assert!(same > snr(&whole[after..], &y[after - 3..]) + 3.0);
            }
        }
    }

    #[test]
    fn a_jump_lands_on_the_same_sound() {
        let bytes = encode(&speechlike(48_000 * 60));
        for rate in [16_000u32, 48_000] {
            let whole = decode(&bytes, rate);
            for at in [0u64, 1, 5_000, 777_777, 1_234_567, 2_879_000]
                .map(|n| n * u64::from(rate) / 48_000)
            {
                let mut f = OpusFile::open(Cursor::new(&bytes), rate).unwrap();
                let from = f.seek(at).unwrap();
                assert!(from <= at && at - from < u64::from(rate) * 2);
                let mut out = Vec::new();
                while out.len() < 20_000 && f.read(&mut out).unwrap() {}
                let skip = (at - from) as usize;
                let n = (out.len() - skip).min(whole.len() - at as usize);
                let same = snr(&whole[at as usize..at as usize + n], &out[skip..skip + n]);
                assert!(same > 35.0, "{rate} {at}: {same}");
            }
        }
    }

    #[test]
    fn cuts_to_the_sample() {
        let x = speechlike(200_000);
        let bytes = encode(&x);
        let whole = decode(&bytes, 48_000);
        for keep in [
            0u64, 1, 959, 960, 23_687, 23_688, 23_689, 24_000, 100_001, 199_999, 200_000, 300_000,
        ] {
            let mut out = Vec::new();
            cut(Cursor::new(&bytes), keep, &mut out).unwrap();
            let y = decode(&out, 48_000);
            assert_eq!(y.len() as u64, keep.min(200_000));
            assert_eq!(y, whole[..y.len()]);
            let mut theirs = ::ogg::PacketReader::new(Cursor::new(&out));
            let mut ended = false;
            while let Some(p) = theirs.read_packet().unwrap() {
                ended = p.last_in_stream();
            }
            assert!(ended);
        }
    }

    #[test]
    fn joined_files_are_read_to_the_end() {
        let (a, b) = (speechlike(50_000), speechlike(90_000));
        let mut bytes = encode(&a);
        let mut w = OpusWriter::new(2, 5).unwrap();
        w.push(&b).unwrap();
        w.finish().unwrap();
        bytes.extend(&w.out);
        let y = decode(&bytes, 48_000);
        assert_eq!(y.len(), 140_000);
        assert_eq!(y[50_000..], decode(&w.out, 48_000));
        let mut f = OpusFile::open(Cursor::new(&bytes), 48_000).unwrap();
        assert_eq!(f.seek(60_000).unwrap(), 50_000);
    }

    fn page_starts(bytes: &[u8]) -> Vec<usize> {
        let mut pages = Pages::new(Cursor::new(bytes)).unwrap();
        let mut starts = Vec::new();
        while let Some(p) = pages.next_page().unwrap() {
            starts.push(p.start as usize);
        }
        starts
    }

    /// What any player sees: pages numbered one after another, each starting
    /// where the one before ended.
    fn pages_follow_on(bytes: &[u8]) {
        let mut pages = Pages::new(Cursor::new(bytes)).unwrap();
        let (mut n, mut end) = (0, 0);
        while let Some(p) = pages.next_page().unwrap() {
            assert_eq!(p.sequence, n);
            n += 1;
            if n <= 2 {
                continue;
            }
            let start = end;
            end = p.granule.unwrap();
            if !p.last {
                assert_eq!(end - start, duration(&p), "page {n}");
            }
        }
        // The crate outside reads it whole, to the same end.
        let mut theirs = ::ogg::PacketReader::new(Cursor::new(bytes));
        let mut last = 0;
        while let Some(p) = theirs.read_packet().unwrap() {
            last = p.absgp_page();
        }
        assert_eq!(last, end);
    }

    #[test]
    fn a_lost_head_is_written_anew_and_nothing_moves() {
        let bytes = encode(&speechlike(48_000 * 20));
        let whole = decode(&bytes, 48_000);
        let starts = page_starts(&bytes);
        let cases = [
            (1, None),
            (30, None),
            (starts[1] + 5, None),
            (starts[2] - 1, None),
            (starts[2] + 40, None),
            (starts[6] + 1, None),
            (starts[3] + 1, Some(20)),
        ];
        for (until, also) in cases {
            let mut broken = bytes.clone();
            broken[..until].fill(0);
            if let Some(page) = also {
                broken[starts[page] + 40] ^= 1;
            }
            // So it was: nothing of it could be heard.
            assert!(measure(Cursor::new(&broken)).map_or(true, |m| m.samples == 0));
            let mut mended = Vec::new();
            mend(Cursor::new(&broken), &mut mended).unwrap();
            pages_follow_on(&mended);
            let y = decode(&mended, 48_000);
            assert_eq!(y.len(), whole.len(), "{until}");
            assert_eq!(
                measure(Cursor::new(&mended)).unwrap().samples,
                whole.len() as u64
            );
            // The sound pages that are touched, each half a second.
            let lost = starts.iter().skip(2).filter(|s| **s < until).count();
            if lost == 0 && also.is_none() {
                assert_eq!(y, whole, "{until}");
                continue;
            }
            let silent = (lost * 24_000).saturating_sub(312);
            assert!(y[..silent].iter().all(|v| v.abs() < 1e-3), "{until}");
            for at in [silent + 9_600, (20 - 1) * 24_000 + 9_600] {
                let same = snr(&whole[at..], &y[at..]);
                assert!(same > 10.0, "{until} at {at}: {same}");
                assert!(same > snr(&whole[at..], &y[at - 3..]) + 3.0);
            }
        }
    }

    #[test]
    fn only_a_file_of_ours_without_its_head_is_mended() {
        let bytes = encode(&speechlike(48_000 * 3));
        let mut out = Vec::new();
        assert!(matches!(
            mend(Cursor::new(&bytes), &mut out),
            Err(Error::Unsupported)
        ));
        let noise: Vec<u8> = (0..50_000u32)
            .map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8)
            .collect();
        assert!(matches!(
            mend(Cursor::new(&noise), &mut out),
            Err(Error::Damaged)
        ));
        // Two channels are not what the writer writes.
        let mut stereo = bytes.clone();
        let starts = page_starts(&bytes);
        stereo[..starts[2]].fill(0);
        let mut pages = Pages::new(Cursor::new(&stereo)).unwrap();
        let page = pages.next_page().unwrap().unwrap();
        let mut packets: Vec<Vec<u8>> = page.packets().map(|(p, _)| p.to_vec()).collect();
        for p in &mut packets {
            p[0] |= 4;
        }
        let place = Place {
            serial: page.serial,
            sequence: page.sequence,
            granule: page.granule.unwrap(),
            first: false,
            last: true,
        };
        let mut only = Vec::new();
        ogg::write_page(place, &packets, &mut only);
        assert!(matches!(
            mend(Cursor::new(&only), &mut out),
            Err(Error::Damaged)
        ));
        assert!(out.is_empty());
    }
}
