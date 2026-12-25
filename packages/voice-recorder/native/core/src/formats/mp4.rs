//! Enough of MP4 to say what is inside, to read a lossless ALAC track, and to
//! find the frames of an AAC track.

use std::io::{Read, Seek, SeekFrom};

use super::{Format, MAX_SECONDS, Sound, Source, aac, mix, read_up_to};
use crate::{Error, Result};

/// Tables of a day of sound take less.
const MAX_MOOV: u64 = 64 << 20;
/// Boxes looked at on the way to the index.
const MAX_BOXES: usize = 100_000;
const MAX_PACKET: u32 = 16 << 20;

pub(super) const AAC_RATES: [u32; 13] = [
    96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8_000,
    7_350,
];

struct Track {
    codec: [u8; 4],
    /// The boxes inside the sample entry.
    inside: Vec<u8>,
    rate: u32,
    channels: u32,
    /// In samples of `rate`.
    length: Option<u64>,
    /// The sample table, with the box of each name.
    table: Vec<u8>,
}

fn u16_at(b: &[u8], at: usize) -> Option<u32> {
    let b = b.get(at..at + 2)?;
    Some(u32::from(u16::from_be_bytes([b[0], b[1]])))
}

fn u32_at(b: &[u8], at: usize) -> Option<u32> {
    let b = b.get(at..at.checked_add(4)?)?;
    Some(u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
}

fn u64_at(b: &[u8], at: usize) -> Option<u64> {
    Some(u64::from(u32_at(b, at)?) << 32 | u64::from(u32_at(b, at + 4)?))
}

/// The boxes lying one after another in `data`.
fn boxes(mut data: &[u8]) -> impl Iterator<Item = (&[u8], &[u8])> {
    std::iter::from_fn(move || {
        let name = data.get(4..8)?;
        let (head, size) = match u32_at(data, 0)? {
            0 => (8, data.len()),
            1 => (16, usize::try_from(u64_at(data, 8)?).ok()?),
            n => (8, n as usize),
        };
        let body = data.get(head..size)?;
        data = &data[size..];
        Some((name, body))
    })
}

/// The first box reached by these names.
fn inner<'a>(data: &'a [u8], path: &[&[u8; 4]]) -> Option<&'a [u8]> {
    let mut data = data;
    for name in path {
        data = boxes(data).find(|(n, _)| n == name)?.1;
    }
    Some(data)
}

struct Found {
    name: [u8; 4],
    /// Where its body begins, how long that is, and where the next box begins.
    body: u64,
    size: u64,
    behind: u64,
}

/// The box at `at` in the file. It may say that it ends behind the file.
fn box_at(from: &mut impl Source, at: u64, end: u64) -> Result<Option<Found>> {
    let mut head = [0u8; 16];
    if at >= end || read_up_to(from, at, &mut head)? < 8 {
        return Ok(None);
    }
    let (skip, size) = match u32_at(&head, 0).unwrap_or(0) {
        0 => (8, end - at),
        1 => (16, u64_at(&head, 8).unwrap_or(0)),
        n => (8, u64::from(n)),
    };
    let behind = at.checked_add(size).filter(|_| size >= skip);
    Ok(behind.map(|behind| Found {
        name: [head[4], head[5], head[6], head[7]],
        body: at + skip,
        size: size - skip,
        behind,
    }))
}

/// Reads the index of the file. A phone recording that was cut off has none.
fn moov(from: &mut impl Source) -> Result<Vec<u8>> {
    let end = from.seek(SeekFrom::End(0)).map_err(Error::reading)?;
    let mut at = 0u64;
    for _ in 0..MAX_BOXES {
        let Some(found) = box_at(from, at, end)? else {
            break;
        };
        if &found.name == b"moov" {
            if found.behind > end || found.size > MAX_MOOV {
                break;
            }
            let mut body = vec![0; found.size as usize];
            from.seek(SeekFrom::Start(found.body))
                .map_err(Error::reading)?;
            from.read_exact(&mut body).map_err(Error::reading)?;
            return Ok(body);
        }
        at = found.behind;
    }
    Err(Error::Damaged)
}

fn parse_track(trak: &[u8]) -> Option<Track> {
    let mdia = inner(trak, &[b"mdia"])?;
    if inner(mdia, &[b"hdlr"])?.get(8..12)? != b"soun" {
        return None;
    }
    let mdhd = inner(mdia, &[b"mdhd"])?;
    let (scale, length) = if mdhd.first() == Some(&1) {
        (u32_at(mdhd, 20)?, u64_at(mdhd, 24)?)
    } else {
        (u32_at(mdhd, 12)?, u64::from(u32_at(mdhd, 16)?))
    };
    let table = inner(mdia, &[b"minf", b"stbl"])?;
    let entries = inner(table, &[b"stsd"])?.get(8..)?;
    let (codec, entry) = boxes(entries).next()?;
    // QuickTime has two longer forms of this entry.
    let start = match u16_at(entry, 8)? {
        1 => 44,
        2 => 64,
        _ => 28,
    };
    let rate = match u32_at(entry, 24)? >> 16 {
        0 => scale,
        r => r,
    };
    let units = u128::from(length) * u128::from(rate) / u128::from(scale.max(1));
    Some(Track {
        codec: codec.try_into().ok()?,
        inside: entry.get(start..).unwrap_or(&[]).to_vec(),
        rate,
        channels: u16_at(entry, 16)?,
        length: u64::try_from(units).ok().filter(|n| *n > 0),
        table: table.to_vec(),
    })
}

fn track(from: &mut impl Source) -> Result<Track> {
    let moov = moov(from)?;
    boxes(&moov)
        .filter(|(n, _)| n == b"trak")
        .find_map(|(_, b)| parse_track(b))
        .ok_or(Error::Unsupported)
}

/// The settings inside `esds`: the kind of codec, and what AAC needs to start.
fn decoder_config(track: &Track) -> Option<(u8, &[u8])> {
    let esds =
        inner(&track.inside, &[b"esds"]).or_else(|| inner(&track.inside, &[b"wave", b"esds"]))?;
    let mut b = esds.get(4..)?;
    let mut kind = None;
    // Descriptors lie inside each other: a tag, a length in groups of 7 bits.
    while let Some((tag, rest)) = b.split_first() {
        let mut len = 0usize;
        let mut used = 0;
        for byte in rest.iter().take(4) {
            used += 1;
            len = len << 7 | (byte & 127) as usize;
            if byte & 128 == 0 {
                break;
            }
        }
        let body = rest.get(used..)?;
        b = match tag {
            3 => {
                let flags = *body.get(2)?;
                let skip = 3
                    + if flags & 0x80 != 0 { 2 } else { 0 }
                    + if flags & 0x40 != 0 {
                        1 + *body.get(3)? as usize
                    } else {
                        0
                    }
                    + if flags & 0x20 != 0 { 2 } else { 0 };
                body.get(skip..)?
            }
            4 => {
                kind = Some(*body.first()?);
                body.get(13..)?
            }
            5 => return Some((kind?, body.get(..len)?)),
            _ => body.get(len..)?,
        };
    }
    Some((kind?, &[]))
}

pub(super) fn detect(from: &mut impl Source) -> Result<Format> {
    let track = track(from)?;
    match &track.codec {
        b"alac" => Ok(Format::Mp4Alac),
        b"mp4a" => match decoder_config(&track) {
            None => Ok(Format::Mp4Aac),
            Some((0x40 | 0x66 | 0x67 | 0x68, config)) => {
                // Kind 42 is the newest AAC, which the systems do not all read.
                let newest = matches!(config, [a, b, ..] if a >> 3 == 31
                    && 32 + (u16::from_be_bytes([*a, *b]) >> 5 & 63) == 42);
                if newest {
                    Err(Error::Unsupported)
                } else {
                    Ok(Format::Mp4Aac)
                }
            }
            Some(_) => Err(Error::Unsupported),
        },
        _ => Err(Error::Unsupported),
    }
}

pub(super) fn has_video(from: &mut impl Source) -> bool {
    moov(from).is_ok_and(|moov| {
        boxes(&moov)
            .filter(|(n, _)| n == b"trak")
            .filter_map(|(_, b)| inner(b, &[b"mdia", b"hdlr"])?.get(8..12))
            .any(|kind| kind == b"vide")
    })
}

pub(super) fn is_amr(from: &mut impl Source) -> bool {
    track(from).is_ok_and(|t| matches!(&t.codec, b"samr" | b"sawb" | b"sawp"))
}

/// Bought sound that only its shop's program plays.
pub(super) fn is_locked(from: &mut impl Source) -> bool {
    track(from).is_ok_and(|t| matches!(&t.codec, b"drms" | b"enca"))
}

pub(super) fn aac_info(from: &mut impl Source) -> Result<(u32, u32, Option<u64>)> {
    let track = track(from)?;
    Ok((track.rate, track.channels.max(1), track.length))
}

pub struct Alac {
    from: Box<dyn Source>,
    decoder: alac::Decoder,
    rate: u32,
    channels: u32,
    per_packet: u64,
    length: Option<u64>,
    packets: Vec<(u64, u32)>,
    next: usize,
    buf: Vec<u8>,
    pcm: Vec<i32>,
    values: Vec<f32>,
}

impl Alac {
    pub fn open(mut from: Box<dyn Source>) -> Result<Self> {
        let track = track(&mut from)?;
        let cookie = inner(&track.inside, &[b"alac"])
            .or_else(|| inner(&track.inside, &[b"wave", b"alac"]))
            .and_then(|b| b.get(4..28))
            .ok_or(Error::Damaged)?;
        let info = alac::StreamInfo::from_cookie(cookie).map_err(|_| Error::Damaged)?;
        let per_packet = info.max_frames_per_packet();
        let sane = (1..=65_536).contains(&per_packet)
            && (1..=8).contains(&info.channels())
            && matches!(info.bit_depth(), 16 | 20 | 24 | 32);
        if !sane {
            return Err(Error::Damaged);
        }
        let end = from.seek(SeekFrom::End(0)).map_err(Error::reading)?;
        let packets = packets(&track.table, end).ok_or(Error::Damaged)?;
        Ok(Self {
            from,
            rate: info.sample_rate(),
            channels: u32::from(info.channels()),
            per_packet: u64::from(per_packet),
            length: track.length,
            packets,
            next: 0,
            buf: Vec::new(),
            pcm: vec![0; info.max_samples_per_packet() as usize],
            values: Vec::new(),
            decoder: alac::Decoder::new(info),
        })
    }
}

/// Where each packet lies, as far as the file goes.
fn packets(table: &[u8], end: u64) -> Option<Vec<(u64, u32)>> {
    let stsz = inner(table, &[b"stsz"])?;
    let stsc = inner(table, &[b"stsc"])?;
    let (same, count) = (u32_at(stsz, 4)?, u32_at(stsz, 8)? as usize);
    let places = (inner(table, &[b"stco"]), inner(table, &[b"co64"]));
    let chunk = |i: usize| match places {
        (Some(b), _) => u32_at(b, 8 + i * 4).map(u64::from),
        (_, Some(b)) => u64_at(b, 8 + i * 8),
        _ => None,
    };
    let runs = u32_at(stsc, 4)? as usize;
    let mut list = Vec::new();
    let mut run = 0;
    for index in 0.. {
        while run + 1 < runs
            && u32_at(stsc, 8 + (run + 1) * 12).is_some_and(|f| f as usize <= index + 1)
        {
            run += 1;
        }
        let (Some(mut at), Some(per)) = (chunk(index), u32_at(stsc, 12 + run * 12)) else {
            break;
        };
        for _ in 0..per {
            if list.len() == count {
                return Some(list);
            }
            let size = if same == 0 {
                u32_at(stsz, 12 + list.len() * 4)?
            } else {
                same
            };
            if size == 0 || size > MAX_PACKET || at.checked_add(u64::from(size))? > end {
                return Some(list);
            }
            list.push((at, size));
            at += u64::from(size);
        }
    }
    Some(list)
}

impl Sound for Alac {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn channels(&self) -> u32 {
        self.channels
    }

    fn length(&self) -> Option<u64> {
        self.length
    }

    fn seek(&mut self, to: u64) -> Result<u64> {
        self.next = ((to / self.per_packet) as usize).min(self.packets.len());
        Ok(self.next as u64 * self.per_packet)
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        let Some((at, size)) = self.packets.get(self.next).copied() else {
            return Ok(false);
        };
        self.next += 1;
        self.buf.resize(size as usize, 0);
        self.from
            .seek(SeekFrom::Start(at))
            .map_err(Error::reading)?;
        self.from
            .read_exact(&mut self.buf)
            .map_err(Error::reading)?;
        let x = self
            .decoder
            .decode_packet(&self.buf, &mut self.pcm)
            .map_err(|_| Error::Damaged)?;
        self.values.clear();
        self.values
            .extend(x.iter().map(|v| *v as f32 / 2_147_483_648.0));
        mix(&self.values, self.channels as usize, out);
        Ok(true)
    }
}

/// What a player needs of an AAC track, with a file's index in one place or in
/// fragments. What does not add up ends the sound there.
pub(super) fn aac_track(from: &mut impl Source) -> Result<aac::Track> {
    let moov = moov(from)?;
    let end = from.seek(SeekFrom::End(0)).map_err(Error::reading)?;
    let (trak, track) = boxes(&moov)
        .filter(|(n, _)| n == b"trak")
        .find_map(|(_, b)| Some((b, parse_track(b)?)))
        .ok_or(Error::Unsupported)?;
    if &track.codec != b"mp4a" {
        return Err(Error::Unsupported);
    }
    let long = |b: &[u8]| b.first() == Some(&1);
    let clock = |path: &[&[u8; 4]], data: &[u8]| {
        let head = inner(data, path)?;
        u32_at(head, if long(head) { 20 } else { 12 }).filter(|n| *n > 0)
    };
    let own = clock(&[b"mdia", b"mdhd"], trak).ok_or(Error::Damaged)?;
    let whole = clock(&[b"mvhd"], &moov).unwrap_or(1);
    let (skip, heard) = heard_part(trak, own, whole);
    let channels = if track.channels == 0 {
        2
    } else {
        track.channels
    };
    let settings = match decoder_config(&track) {
        Some((_, config)) if !config.is_empty() => config.to_vec(),
        _ => plain_settings(track.rate, channels).ok_or(Error::Damaged)?,
    };
    let mut list = Frames {
        list: Vec::new(),
        end,
        latest: MAX_SECONDS * u64::from(own),
        damaged: false,
    };
    indexed(&track.table, &mut list)?;
    if let Some(more) = inner(&moov, &[b"mvex"]) {
        let head = inner(trak, &[b"tkhd"]).ok_or(Error::Damaged)?;
        let id = u32_at(head, if long(head) { 20 } else { 12 }).ok_or(Error::Damaged)?;
        fragments(from, more, id, &mut list)?;
    }
    Ok(aac::Track {
        config: aac::Config {
            settings,
            rate: track.rate,
            channels,
            alone: false,
        },
        clock: own,
        skip,
        heard,
        frames: list.list,
        damaged: list.damaged,
    })
}

/// The settings of the plain kind of AAC, for a file that leaves them out.
fn plain_settings(rate: u32, channels: u32) -> Option<Vec<u8>> {
    let rate = AAC_RATES.iter().position(|r| *r == rate)? as u8;
    let channels = u8::try_from(channels).ok().filter(|n| *n < 8)?;
    Some(vec![2 << 3 | rate >> 1, rate << 7 | channels << 3])
}

/// What the edit list says is heard: the seconds before it, and how many.
fn heard_part(trak: &[u8], own: u32, whole: u32) -> (f64, Option<f64>) {
    let list = inner(trak, &[b"edts", b"elst"]).unwrap_or(&[]);
    let long = list.first() == Some(&1);
    let entries = list.get(8..).unwrap_or(&[]);
    for entry in entries.chunks_exact(if long { 20 } else { 12 }) {
        let (heard, from) = if long {
            (u64_at(entry, 0), u64_at(entry, 8).map(|n| n as i64))
        } else {
            (
                u32_at(entry, 0).map(u64::from),
                u32_at(entry, 4).map(|n| i64::from(n as i32)),
            )
        };
        let (Some(heard), Some(from)) = (heard, from) else {
            break;
        };
        // An empty one only says that the track begins later.
        if from >= 0 {
            let heard = (heard > 0).then(|| heard as f64 / f64::from(whole));
            return (from as f64 / f64::from(own), heard);
        }
    }
    (0.0, None)
}

struct Frames {
    list: Vec<aac::Frame>,
    /// Where the file ends.
    end: u64,
    /// A frame that says it comes later is damage.
    latest: u64,
    damaged: bool,
}

impl Frames {
    /// `false` when there is nothing more to take.
    fn add(&mut self, at: u64, time: u64, size: u32) -> Result<bool> {
        if at
            .checked_add(u64::from(size))
            .is_none_or(|behind| behind > self.end)
        {
            self.damaged = true;
            return Ok(false);
        }
        if self.list.len() == aac::MAX_FRAMES || time > self.latest {
            return Err(Error::TooLong);
        }
        self.list.push(aac::Frame { at, time, size });
        Ok(true)
    }
}

/// The frames of a file with its index in one place.
fn indexed(table: &[u8], to: &mut Frames) -> Result<()> {
    let need = |name| inner(table, &[name]).ok_or(Error::Damaged);
    let (sizes, runs, times) = (need(b"stsz")?, need(b"stsc")?, need(b"stts")?);
    let short = inner(table, &[b"stco"]);
    let places = short.or_else(|| inner(table, &[b"co64"]));
    let places = places.ok_or(Error::Damaged)?;
    let (same, count) = (u32_at(sizes, 4), u32_at(sizes, 8));
    let (Some(same), Some(count)) = (same, count) else {
        return Err(Error::Damaged);
    };
    let (mut frame, mut run, mut time_run) = (0u32, 0usize, 0usize);
    let mut left = u32_at(times, 8).unwrap_or(0);
    let mut step = u32_at(times, 12).unwrap_or(1024);
    let mut time = 0u64;
    for chunk in 0..u32_at(places, 4).unwrap_or(0) {
        let next_run = |run: usize| u32_at(runs, 8 + (run + 1) * 12);
        while next_run(run).is_some_and(|first| first <= chunk + 1) {
            run += 1;
        }
        let index = chunk as usize;
        let at = match short {
            Some(places) => u32_at(places, 8 + index * 4).map(u64::from),
            None => u64_at(places, 8 + index * 8),
        };
        let (Some(mut at), Some(inside)) = (at, u32_at(runs, 12 + run * 12)) else {
            break;
        };
        for _ in 0..inside {
            if frame == count {
                return Ok(());
            }
            while left == 0 {
                let next = 8 + (time_run + 1) * 8;
                let (Some(n), Some(d)) = (u32_at(times, next), u32_at(times, next + 4)) else {
                    break;
                };
                time_run += 1;
                (left, step) = (n, d);
            }
            left = left.saturating_sub(1);
            let size = match same {
                0 => u32_at(sizes, 12 + frame as usize * 4),
                same => Some(same),
            };
            let Some(size) = size else {
                return Ok(());
            };
            if !to.add(at, time, size)? {
                return Ok(());
            }
            at += u64::from(size);
            time += u64::from(step);
            frame += 1;
        }
    }
    Ok(())
}

/// The frames that lie in fragments, with an index in front of each.
fn fragments(from: &mut impl Source, more: &[u8], id: u32, to: &mut Frames) -> Result<()> {
    let usual = boxes(more)
        .filter(|(n, _)| n == b"trex")
        .find(|(_, b)| u32_at(b, 4) == Some(id))
        .map(|(_, b)| (u32_at(b, 12), u32_at(b, 16)));
    let usual = match usual {
        Some((duration, size)) => (duration.unwrap_or(1024), size.unwrap_or(0)),
        None => (1024, 0),
    };
    let (mut at, mut time, mut index) = (0, 0, 0);
    for _ in 0..MAX_BOXES {
        let Some(found) = box_at(from, at, to.end)? else {
            break;
        };
        if &found.name == b"moof" {
            index += found.size;
            if found.behind > to.end || index > MAX_MOOV {
                to.damaged = true;
                break;
            }
            let mut body = vec![0; found.size as usize];
            from.seek(SeekFrom::Start(found.body))
                .map_err(Error::reading)?;
            from.read_exact(&mut body).map_err(Error::reading)?;
            for (name, part) in boxes(&body) {
                let whole = name != b"traf" || fragment(part, at, id, usual, &mut time, to)?;
                if !whole {
                    return Ok(());
                }
            }
        }
        at = found.behind;
    }
    Ok(())
}

/// `time` is where the last one ended, and is moved on. `false` when there is nothing more to take.
fn fragment(
    traf: &[u8],
    start: u64,
    id: u32,
    (mut duration, mut size): (u32, u32),
    time: &mut u64,
    to: &mut Frames,
) -> Result<bool> {
    let Some(head) = inner(traf, &[b"tfhd"]).filter(|h| u32_at(h, 4) == Some(id)) else {
        return Ok(true);
    };
    let flags = u32_at(head, 0).unwrap_or(0);
    let mut base = start;
    let mut p = 8;
    if flags & 0x1 != 0 {
        base = u64_at(head, p).ok_or(Error::Damaged)?;
        p += 8;
    }
    if flags & 0x2 != 0 {
        p += 4;
    }
    if flags & 0x8 != 0 {
        duration = u32_at(head, p).ok_or(Error::Damaged)?;
        p += 4;
    }
    if flags & 0x10 != 0 {
        size = u32_at(head, p).ok_or(Error::Damaged)?;
    }
    if let Some(begins) = inner(traf, &[b"tfdt"]) {
        let begins = if begins.first() == Some(&1) {
            u64_at(begins, 4)
        } else {
            u32_at(begins, 4).map(u64::from)
        };
        *time = begins.unwrap_or(*time);
    }
    let mut at = base;
    for (_, run) in boxes(traf).filter(|(n, _)| n == b"trun") {
        let flags = u32_at(run, 0).unwrap_or(0);
        let mut q = 8;
        if flags & 0x1 != 0 {
            let offset = u32_at(run, q).ok_or(Error::Damaged)?;
            at = base
                .checked_add_signed(i64::from(offset as i32))
                .ok_or(Error::Damaged)?;
            q += 4;
        }
        if flags & 0x4 != 0 {
            q += 4;
        }
        for _ in 0..u32_at(run, 4).unwrap_or(0) {
            let mut own = |flag: u32, usual: u32| {
                if flags & flag == 0 {
                    return Some(usual);
                }
                q += 4;
                u32_at(run, q - 4)
            };
            let (Some(d), Some(n)) = (own(0x100, duration), own(0x200, size)) else {
                return Ok(true);
            };
            let _ = (own(0x400, 0), own(0x800, 0));
            if !to.add(at, *time, n)? {
                return Ok(false);
            }
            at += u64::from(n);
            *time = time.saturating_add(u64::from(d));
        }
    }
    Ok(true)
}
