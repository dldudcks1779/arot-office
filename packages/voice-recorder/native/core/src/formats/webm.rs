//! Opus in WebM, which is what browsers record.

use std::io::{self, ErrorKind, Read, Seek, SeekFrom};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use matroska_demuxer::{DemuxError, Frame, MatroskaFile, TrackType};

use super::{MAX_SECONDS, Shared, Sound, Source, read_up_to};
use crate::codec::{Decoder, packet_samples};
use crate::opus_file::{Head, SETTLE};
use crate::{Error, RATE, Result};

/// Frames carry their time in milliseconds, so a smaller step is rounding.
const HOLE: u64 = RATE as u64 / 20;

/// Reads and pieces read between two frames, and frames without sound in a row,
/// after which a file is taken for one made to waste time. Reads count too: an
/// element that holds nothing is two of them and no piece, and a file can have
/// millions.
const MAX_STEPS: u32 = 1_000_000;
const MAX_BARREN: u32 = 100_000;
/// More than a day of the usual ones.
const MAX_PACKETS: usize = 5_000_000;
/// Small, because the demuxer jumps a lot.
const PIECE: usize = 1 << 12;
const MAX_ASKED: usize = 1 << 12;

/// What the demuxer does with the file.
#[derive(Default)]
struct Watch {
    /// Reads and pieces read since the last frame, which may be a lot for very few bytes.
    steps: AtomicU32,
    /// How many of them are let through.
    most: u32,
    /// Where it asked for how many bytes since then. Once it gives a frame, one of them is that.
    asked: Mutex<Vec<(u64, usize)>>,
}

struct Reader {
    from: Shared,
    watch: Arc<Watch>,
    piece: Vec<u8>,
    /// Where `piece` lies in the file, and how much of it is there.
    start: u64,
    filled: usize,
    at: u64,
}

impl Read for Reader {
    /// Gives all that was asked for, unless the file ends.
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.watch.steps.fetch_add(1, Ordering::Relaxed) > self.watch.most {
            return Err(ErrorKind::InvalidData.into());
        }
        if let Ok(mut asked) = self.watch.asked.lock() {
            if asked.len() >= MAX_ASKED {
                // Few of them come behind the frame.
                asked.drain(..MAX_ASKED / 2);
            }
            asked.push((self.at, buf.len()));
        }
        let mut n = 0;
        while n < buf.len() {
            let inside = self.at.checked_sub(self.start);
            let Some(inside) = inside.filter(|i| *i < self.filled as u64) else {
                if self.watch.steps.fetch_add(1, Ordering::Relaxed) > self.watch.most {
                    return Err(ErrorKind::InvalidData.into());
                }
                self.start = self.at;
                self.filled = 0;
                self.filled =
                    read_up_to(&mut self.from, self.at, &mut self.piece).map_err(|e| match e {
                        Error::Io(e) => e,
                        _ => ErrorKind::InvalidData.into(),
                    })?;
                if self.filled == 0 {
                    break;
                }
                continue;
            };
            let ready = &self.piece[inside as usize..self.filled];
            let some = ready.len().min(buf.len() - n);
            buf[n..n + some].copy_from_slice(&ready[..some]);
            n += some;
            self.at += some as u64;
        }
        Ok(n)
    }
}

impl Seek for Reader {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let to = match to {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::Current(n) => self.at.checked_add_signed(n),
            SeekFrom::End(_) => Some(self.from.seek(to)?),
        };
        self.at = to.ok_or(ErrorKind::InvalidInput)?;
        Ok(self.at)
    }
}

/// Where a packet lies, and the raw position it begins at.
#[derive(Clone, Copy)]
struct Packet {
    at: u64,
    size: u32,
    raw: u64,
}

/// All packets, and where the last one ends.
#[derive(Default)]
struct Index {
    packets: Vec<Packet>,
    end: u64,
}

enum Step {
    /// A frame of the sound, and the raw position it begins at.
    Frame(u64),
    Other,
    End,
}

pub struct Webm {
    file: MatroskaFile<Reader>,
    watch: Arc<Watch>,
    barren: u32,
    frame: Frame,
    track: u64,
    /// Nanoseconds in one step of the file's clock.
    tick: u64,
    head: Head,
    rate: u32,
    decoder: Decoder,
    /// The raw position, counted as in an Ogg Opus file.
    raw: u64,
    start: Option<u64>,
    length: Option<u64>,
    /// Made when somebody jumps. From then on packets are read by it.
    index: Option<Index>,
    next: usize,
    from: Shared,
}

fn error(e: DemuxError) -> Error {
    match e {
        DemuxError::IoError(e) => Error::reading(e),
        _ => Error::Damaged,
    }
}

impl Webm {
    pub fn has_video(&self) -> bool {
        let tracks = self.file.tracks();
        tracks.iter().any(|t| t.track_type() == TrackType::Video)
    }

    pub fn open(from: Box<dyn Source>, rate: u32) -> Result<Self> {
        Self::open_with(from, rate, MAX_STEPS)
    }

    fn open_with(from: Box<dyn Source>, rate: u32, most: u32) -> Result<Self> {
        let watch = Arc::new(Watch {
            most,
            ..Watch::default()
        });
        let from = Shared::new(from);
        let reader = Reader {
            from: from.clone(),
            watch: Arc::clone(&watch),
            piece: vec![0; PIECE],
            start: 0,
            filled: 0,
            at: 0,
        };
        let file = MatroskaFile::open(reader).map_err(error)?;
        // Reading the head counts for nothing that follows: an index of every block of a long
        // recording takes many reads, and the first frames would be held against it.
        watch.steps.store(0, Ordering::Relaxed);
        let track = file
            .tracks()
            .iter()
            .find(|t| t.codec_id() == "A_OPUS")
            .ok_or(Error::Unsupported)?;
        let head = Head::parse(track.codec_private().ok_or(Error::Damaged)?)?;
        let number = track.track_number().get();
        let tick = file.info().timestamp_scale().get();
        let length = file
            .info()
            .duration()
            .filter(|d| d.is_finite() && *d > 0.0)
            .map(|d| (d * tick as f64 / 1e9 * f64::from(rate)) as u64);
        Ok(Self {
            file,
            watch,
            barren: 0,
            frame: Frame::default(),
            track: number,
            tick,
            head,
            rate,
            decoder: Decoder::new(rate, head.gain)?,
            raw: 0,
            start: None,
            length,
            index: None,
            next: 0,
            from,
        })
    }

    /// Raw samples in one that comes out.
    fn per_sample(&self) -> u64 {
        u64::from(RATE / self.rate)
    }

    /// Samples at the start that nobody hears.
    fn before(&self) -> u64 {
        self.head.pre_skip.div_ceil(self.per_sample())
    }

    /// Reads the next frame into `self.frame`.
    fn step(&mut self) -> Result<Step> {
        if let Ok(mut asked) = self.watch.asked.lock() {
            asked.clear();
        }
        if !self.file.next_frame(&mut self.frame).map_err(error)? {
            return Ok(Step::End);
        }
        self.watch.steps.store(0, Ordering::Relaxed);
        self.barren += 1;
        if self.barren > MAX_BARREN {
            return Err(Error::Damaged);
        }
        if self.frame.track != self.track {
            return Ok(Step::Other);
        }
        let ns = u128::from(self.frame.timestamp) * u128::from(self.tick);
        let at = u64::try_from(ns * u128::from(RATE) / 1_000_000_000).unwrap_or(u64::MAX);
        let at = at.saturating_sub(*self.start.get_or_insert(at));
        if at <= self.raw + HOLE {
            return Ok(Step::Frame(self.raw));
        }
        // Sound the recorder left out, or lost: what follows stays on time.
        if at > MAX_SECONDS * u64::from(RATE) {
            return Err(Error::Damaged);
        }
        let k = self.per_sample();
        Ok(Step::Frame(self.raw + (at - self.raw) / k * k))
    }

    /// Where the frame lies that was just read.
    fn place(&mut self) -> Result<u64> {
        let data = &self.frame.data;
        let mut asked = match self.watch.asked.lock() {
            Ok(mut asked) => std::mem::take(&mut *asked),
            Err(_) => return Err(Error::Damaged),
        };
        asked.retain(|(_, n)| *n == data.len());
        let mut there = vec![0; data.len()];
        while let Some((at, _)) = asked.pop() {
            if asked.is_empty() {
                return Ok(at);
            }
            read_up_to(&mut self.from, at, &mut there)?;
            if there == *data {
                return Ok(at);
            }
        }
        Err(Error::Damaged)
    }

    /// Looks at every frame from the start, as far as the file can be read.
    fn find_packets(&mut self) -> Result<Index> {
        self.file.seek(0).map_err(error)?;
        (self.raw, self.start, self.barren) = (0, None, 0);
        let mut packets = Vec::new();
        while packets.len() < MAX_PACKETS {
            let raw = match self.step() {
                Ok(Step::Frame(raw)) => raw,
                Ok(Step::Other) => continue,
                Ok(Step::End) | Err(Error::Damaged) => break,
                Err(e) => return Err(e),
            };
            let samples = packet_samples(&self.frame.data);
            if samples > 0 {
                self.barren = 0;
            }
            packets.push(Packet {
                at: self.place()?,
                size: u32::try_from(self.frame.data.len()).map_err(|_| Error::Damaged)?,
                raw,
            });
            self.raw = raw + samples;
        }
        Ok(Index {
            packets,
            end: self.raw,
        })
    }

    fn index(&mut self) -> Result<&Index> {
        let index = match self.index.take() {
            Some(index) => index,
            None => self.find_packets()?,
        };
        Ok(self.index.insert(index))
    }

    /// Decodes `self.frame`, which begins at `raw`.
    fn play(&mut self, raw: u64, out: &mut Vec<f32>) {
        let k = self.per_sample();
        out.resize(out.len() + (raw.saturating_sub(self.raw) / k) as usize, 0.0);
        let len = packet_samples(&self.frame.data);
        let skip = self.head.pre_skip.saturating_sub(raw).min(len).div_ceil(k) as usize;
        match self.decoder.decode(&self.frame.data) {
            Ok(x) => {
                self.barren = 0;
                out.extend_from_slice(x.get(skip..).unwrap_or(&[]));
            }
            Err(_) => out.resize(out.len() + ((len / k) as usize).saturating_sub(skip), 0.0),
        }
        self.raw = raw + len;
    }
}

impl Sound for Webm {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn channels(&self) -> u32 {
        self.head.channels
    }

    fn length(&self) -> Option<u64> {
        self.length
    }

    fn measure(&mut self) -> Result<u64> {
        let end = self.index()?.end;
        Ok((end / self.per_sample()).saturating_sub(self.before()))
    }

    fn seek(&mut self, to: u64) -> Result<u64> {
        let (k, before) = (self.per_sample(), self.before());
        let goal = to
            .saturating_add(before)
            .saturating_mul(k)
            .saturating_sub(SETTLE);
        let packets = &self.index()?.packets;
        let next = packets.partition_point(|p| p.raw <= goal).saturating_sub(1);
        // Either the start, or a place behind all that is skipped.
        let raw = packets.get(next).map_or(0, |p| p.raw);
        let (next, raw) = if raw / k < before {
            (0, 0)
        } else {
            (next, raw)
        };
        (self.next, self.raw) = (next, raw);
        self.decoder = Decoder::new(self.rate, self.head.gain)?;
        Ok((raw / k).saturating_sub(before))
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        let Some(index) = &self.index else {
            return Ok(match self.step()? {
                Step::End => false,
                Step::Other => true,
                Step::Frame(raw) => {
                    self.play(raw, out);
                    true
                }
            });
        };
        let Some(packet) = index.packets.get(self.next).copied() else {
            return Ok(false);
        };
        self.next += 1;
        self.frame.data.resize(packet.size as usize, 0);
        let there = read_up_to(&mut self.from, packet.at, &mut self.frame.data)?;
        self.frame.data.truncate(there);
        self.play(packet.raw, out);
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use super::*;

    const LIVE: &[u8] = include_bytes!("../../tests/fixtures/live.webm");

    /// How many reads it takes to open the file.
    fn to_open() -> u32 {
        let webm = Webm::open(Box::new(Cursor::new(LIVE)), 16_000).unwrap();
        let watch = Arc::new(Watch {
            most: u32::MAX,
            ..Watch::default()
        });
        drop(webm);
        let reader = Reader {
            from: Shared::new(Box::new(Cursor::new(LIVE))),
            watch: Arc::clone(&watch),
            piece: vec![0; PIECE],
            start: 0,
            filled: 0,
            at: 0,
        };
        MatroskaFile::open(reader).unwrap();
        watch.steps.load(Ordering::Relaxed)
    }

    #[test]
    fn what_opening_took_is_not_held_against_the_frames() {
        let head = to_open();
        assert!(head > 10, "{head}");
        // As many as opening takes, and one: the frames after it are still read.
        let mut webm = Webm::open_with(Box::new(Cursor::new(LIVE)), 16_000, head + 1).unwrap();
        let mut out = Vec::new();
        while webm.read(&mut out).unwrap() {}
        assert!(out.len() > 16_000, "{}", out.len());
    }
}
