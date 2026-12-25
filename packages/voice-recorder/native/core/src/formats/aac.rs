//! AAC, in MP4 or bare. The system decodes the frames ([`crate::system`]);
//! which frames there are and where each one belongs is worked out here, the same
//! way on every phone and the same way as on a computer (`apps/voice/src/decoder`).
//!
//! A frame that cannot be decoded becomes silence of its own length, so that
//! everything behind it stays where it is.

use std::collections::VecDeque;
use std::io::SeekFrom;
use std::sync::Arc;

use super::{MAX_SECONDS, RATES, Sound, Source, mp4, read_up_to};
use crate::{Error, Result};

/// A shorter gap between two frames is rounding.
const HOLE_MS: u64 = 15;
/// Damaged frames after which the file is given up where it is.
const MOST_DAMAGED: u32 = 2_000;
/// Each takes as long as the system is waited for.
const MOST_STUCK: u32 = 3;
/// No frame of AAC comes near this.
const MAX_FRAME: u32 = 1 << 16;
/// More than a day of the usual ones.
pub(super) const MAX_FRAMES: usize = 4_500_000;
/// Frames that tell what comes out of the decoder.
const FIRST: usize = 24;
/// Decoded before a place that is jumped to: half a second, in which the decoder
/// finds what it needs for the upper half of the sound.
const WARM: usize = 12;
const HIDDEN_HALF: bool = !cfg!(target_os = "android");
/// So many frames without an answer, and the decoder is taken for a stuck one.
const MOST_INSIDE: u64 = 2_000;
/// Silence handed over at once: a damaged clock can ask for any amount.
const MOST_QUIET: u64 = 1 << 16;

/// Bytes in front of every frame of a bare file.
pub const BARE_HEAD: usize = 7;

/// What a decoder has to know before the first frame.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Config {
    /// The `AudioSpecificConfig`.
    pub settings: Vec<u8>,
    /// What the file says, which is half of the real rate for one kind of AAC.
    pub rate: u32,
    pub channels: u32,
    /// The decoder gets one frame at a time, because with many at once it did not
    /// do what was expected of it.
    pub alone: bool,
}

impl Config {
    /// What stands in front of a frame of `size` bytes in a bare file, for a
    /// decoder that takes several frames at once. `None`: such a file cannot hold
    /// this kind.
    #[must_use]
    pub fn bare_head(&self, size: usize) -> Option<[u8; BARE_HEAD]> {
        let (kind, rate, channels) = self.plain_kind()?;
        let size = u32::try_from(size + BARE_HEAD).ok()?;
        if size >= 1 << 13 {
            return None;
        }
        Some([
            0xff,
            0xf1,
            (kind - 1) << 6 | rate << 2 | channels >> 2,
            channels << 6 | (size >> 11) as u8,
            (size >> 3) as u8,
            (size << 5) as u8 | 0x1f,
            0xfc,
        ])
    }

    /// The rate of the lower half and the channels, as a bare file would name them.
    #[must_use]
    pub fn bare_form(&self) -> Option<(u32, u32)> {
        let (_, rate, channels) = self.plain_kind()?;
        let rate = mp4::AAC_RATES.get(usize::from(rate)).copied()?;
        // The last number stands for eight.
        Some((rate, if channels == 7 { 8 } else { channels.into() }))
    }

    /// The same sound, with an upper half announced. `None` when it is announced
    /// already, or cannot be there: only a low rate is given one.
    fn with_upper_half(&self) -> Option<Self> {
        let (kind, rate, channels) = self.plain_kind()?;
        let hz = *mp4::AAC_RATES.get(usize::from(rate))?;
        let upper = mp4::AAC_RATES.iter().position(|r| *r == 2 * hz)?;
        if kind != 2 || hz > 24_000 || self.settings.first()? >> 3 != 2 {
            return None;
        }
        // The kind 5, the lower rate, the channels, the rate with the upper half,
        // the kind of the lower half, and three zeros: 25 bits.
        let bits = [
            (5, 5),
            (rate, 4),
            (channels, 4),
            (upper as u8, 4),
            (2, 5),
            (0, 3),
        ];
        let all = bits
            .iter()
            .fold(0u32, |all, (value, n)| all << n | u32::from(*value));
        Some(Self {
            settings: (all << 7).to_be_bytes().to_vec(),
            rate: 2 * hz,
            ..self.clone()
        })
    }

    /// The kind, the number of the rate, and the channels, as long as each is one
    /// that a bare file has a word for.
    fn plain_kind(&self) -> Option<(u8, u8, u8)> {
        let mut at = 0;
        let mut bits = |n: usize| {
            let value = (at..at + n).try_fold(0u8, |value, i| {
                let byte = self.settings.get(i / 8)?;
                Some(value << 1 | byte >> (7 - i % 8) & 1)
            });
            at += n;
            value
        };
        let (mut kind, rate, channels) = (bits(5)?, bits(4)?, bits(4)?);
        // The upper half is announced in front of the plain kind; a decoder finds it by itself.
        if matches!(kind, 5 | 29) {
            let upper = bits(4)?;
            kind = bits(5)?;
            if upper == 15 || kind != 2 {
                return None;
            }
        }
        let long = bits(1)? == 0;
        let fine = (1..=4).contains(&kind) && usize::from(rate) < mp4::AAC_RATES.len();
        (fine && (1..=7).contains(&channels) && long).then_some((kind, rate, channels))
    }
}

/// Samples that came out, mixed to one channel.
#[derive(Debug, Clone, PartialEq)]
pub struct Piece {
    pub rate: u32,
    pub samples: Vec<f32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Failed {
    /// One of the frames cannot be decoded, and this decoder is of no more use.
    Frame,
    /// Nothing came back in time.
    Stuck,
}

/// A decoder of the system. What a frame becomes may come out later than at once,
/// but in order, and beginning with the first frame.
pub trait FrameDecoder: Send {
    fn put(&mut self, frame: &[u8], out: &mut Vec<Piece>) -> std::result::Result<(), Failed>;
    /// Gives all that is still inside. Nothing else follows.
    fn end(&mut self, out: &mut Vec<Piece>) -> std::result::Result<(), Failed>;
}

/// Makes a decoder, or `None` when the system has none.
pub type Make = Arc<dyn Fn(&Config) -> Option<Box<dyn FrameDecoder>> + Send + Sync>;

/// Where a frame lies.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Frame {
    pub at: u64,
    /// In steps of the track's clock, and once the sound is open in samples.
    pub time: u64,
    pub size: u32,
}

#[derive(Debug)]
pub(super) struct Track {
    pub config: Config,
    /// Steps of the track's clock in a second.
    pub clock: u32,
    /// Seconds at the beginning that only wake the decoder.
    pub skip: f64,
    /// Seconds after those, when the file says so.
    pub heard: Option<f64>,
    pub frames: Vec<Frame>,
    /// The file ends before its frames do, or something between them was lost.
    pub damaged: bool,
}

/// What lies in the decoder.
struct Run {
    decoder: Box<dyn FrameDecoder>,
    /// The first frame that went in.
    first: usize,
    /// Samples that came out of it, and those of them that were handed over.
    got: u64,
    out: u64,
    /// How much silence belongs behind so many samples of `out`.
    gaps: VecDeque<(u64, u64)>,
}

pub struct Aac {
    from: Box<dyn Source>,
    make: Make,
    config: Config,
    frames: Vec<Frame>,
    rate: u32,
    /// Samples a frame becomes.
    per_frame: u64,
    /// The part that is heard, counted from the first frame.
    heard: (u64, u64),
    damaged: bool,
    bad: u32,
    stuck: u32,
    next: usize,
    /// Where the next sample that comes out belongs, counted as `heard` is.
    at: u64,
    /// Up to here there is silence before anything else.
    quiet: u64,
    run: Option<Run>,
    /// What came out and was not handed over yet, and what became of the decoder
    /// behind that.
    ready: VecDeque<Vec<f32>>,
    ended: bool,
    failed: Option<Failed>,
    bytes: Vec<u8>,
    pieces: Vec<Piece>,
}

impl Aac {
    pub fn open(mut from: Box<dyn Source>, bare: bool, make: Make) -> Result<Self> {
        let track = if bare {
            bare_track(&mut from)?
        } else {
            mp4::aac_track(&mut from)?
        };
        let mut sound = Self {
            from,
            make,
            config: track.config,
            frames: track.frames,
            rate: 0,
            per_frame: 0,
            heard: (0, 0),
            damaged: track.damaged,
            bad: 0,
            stuck: 0,
            next: 0,
            at: 0,
            quiet: 0,
            run: None,
            ready: VecDeque::new(),
            ended: false,
            failed: None,
            bytes: Vec::new(),
            pieces: Vec::new(),
        };
        sound.find_form()?;
        sound.place_frames(track.clock);
        let seconds = |s: f64| (s.max(0.0) * f64::from(sound.rate)).round() as u64;
        let all = sound.frames.last().map_or(0, |f| f.time + sound.per_frame);
        let skip = seconds(track.skip);
        let end = match track.heard {
            Some(heard) => all.min(skip.saturating_add(seconds(heard))),
            None => all,
        };
        if skip >= end {
            return Err(Error::Damaged);
        }
        let short = |heard| (end - skip) as f64 / f64::from(sound.rate) < heard - 0.5;
        sound.damaged |= track.heard.is_some_and(short);
        sound.heard = (skip, end);
        Ok(sound)
    }

    /// Decodes a few frames to see what rate comes out, and how much for each.
    fn find_form(&mut self) -> Result<()> {
        match self.try_form() {
            Err(Error::Damaged) => {
                self.config.alone = true;
                self.try_form()?;
            }
            other => other?,
        }
        // Android's decoder finds an upper half that is not announced.
        if HIDDEN_HALF {
            self.find_upper_half()?;
        }
        Ok(())
    }

    /// Looks whether there is an upper half that nobody announced, in the frames
    /// themselves: what comes out above the lower half can be next to nothing.
    fn find_upper_half(&mut self) -> Result<()> {
        let Some(config) = self.config.with_upper_half() else {
            return Ok(());
        };
        if self.rate >= config.rate {
            return Ok(());
        }
        let frames: Vec<Frame> = self
            .frames
            .iter()
            .filter(|f| (1..=MAX_FRAME).contains(&f.size))
            .take(FIRST)
            .copied()
            .collect();
        let mut carry = 0;
        for frame in &frames {
            if self.load(*frame)? && carries_upper_half(&self.bytes) {
                carry += 1;
            }
        }
        // One frame in a hundred may look so by chance; a sound that has an
        // upper half has it in every frame.
        if frames.is_empty() || carry * 4 < frames.len() * 3 {
            return Ok(());
        }
        let plain = (self.rate, self.per_frame, self.config.clone());
        self.config = config;
        if self.try_form().is_err() {
            (self.rate, self.per_frame, self.config) = plain;
        }
        Ok(())
    }

    fn try_form(&mut self) -> Result<()> {
        for some in 0..8 {
            let frames: Vec<Frame> = self
                .frames
                .iter()
                .filter(|f| (1..=MAX_FRAME).contains(&f.size))
                .skip(some * FIRST)
                .take(FIRST)
                .copied()
                .collect();
            if frames.is_empty() {
                break;
            }
            let mut decoder = (self.make)(&self.config).ok_or(Error::NeedsPlatform)?;
            let mut pieces = Vec::new();
            let mut went = || -> Result<std::result::Result<(), Failed>> {
                for frame in &frames {
                    if !self.load(*frame)? {
                        return Ok(Err(Failed::Frame));
                    }
                    if let Err(failed) = decoder.put(&self.bytes, &mut pieces) {
                        return Ok(Err(failed));
                    }
                }
                Ok(decoder.end(&mut pieces))
            };
            match went()? {
                Ok(()) => {}
                Err(Failed::Frame) => continue,
                Err(Failed::Stuck) => return Err(Error::Damaged),
            }
            // At the very start it may not have found the upper half yet.
            let Some(rate) = pieces.last().map(|p| p.rate) else {
                continue;
            };
            let samples: usize = pieces
                .iter()
                .filter_map(|p| same_rate(p, rate))
                .map(|x| x.len())
                .sum();
            let each = samples as f64 / frames.len() as f64;
            let near = |n: &u64| (each - *n as f64).abs();
            let per_frame = [960, 1024, 1920, 2048]
                .into_iter()
                .min_by(|a, b| near(a).total_cmp(&near(b)));
            if let (Some(per_frame), true) = (per_frame, RATES.contains(&rate) && samples > 0) {
                (self.rate, self.per_frame) = (rate, per_frame);
                return Ok(());
            }
        }
        Err(Error::Damaged)
    }

    /// From the file's clock to samples. One frame follows the other, unless the
    /// clock says that something is missing.
    fn place_frames(&mut self, clock: u32) {
        let (rate, hole) = (
            u128::from(self.rate),
            u64::from(self.rate) * HOLE_MS / 1_000,
        );
        let mut end = 0;
        for frame in &mut self.frames {
            let half = u128::from(clock) / 2;
            let due = (u128::from(frame.time) * rate + half) / u128::from(clock.max(1));
            let due = u64::try_from(due).unwrap_or(u64::MAX);
            frame.time = if due > end + hole { due } else { end };
            end = frame.time + self.per_frame;
        }
    }

    /// Reads a frame into `bytes`. `false`: the file ends before it does.
    fn load(&mut self, frame: Frame) -> Result<bool> {
        self.bytes.resize(frame.size as usize, 0);
        Ok(read_up_to(&mut self.from, frame.at, &mut self.bytes)? == self.bytes.len())
    }

    /// Adds silence up to `quiet`, or a part of it.
    fn wait(&mut self, out: &mut Vec<f32>) {
        // What lies before the part that is heard costs nothing.
        self.at = self.at.max(self.quiet.min(self.heard.0));
        let some = (self.quiet - self.at).min(MOST_QUIET);
        out.resize(out.len() + self.heard_part(some).len(), 0.0);
        self.at += some;
    }

    /// Which of the next `n` samples are heard.
    fn heard_part(&self, n: u64) -> std::ops::Range<usize> {
        let inside = |edge: u64| edge.saturating_sub(self.at).min(n) as usize;
        let (from, to) = (inside(self.heard.0), inside(self.heard.1));
        from..to.max(from)
    }

    /// Hands over the next piece that came out, up to a gap.
    fn give(&mut self, mut x: Vec<f32>, out: &mut Vec<f32>) {
        let Some(run) = &mut self.run else {
            return;
        };
        if let Some((behind, samples)) = run.gaps.front().copied() {
            let until = behind.saturating_sub(run.out);
            if until <= x.len() as u64 {
                run.gaps.pop_front();
                self.ready.push_front(x.split_off(until as usize));
                self.quiet = self.at + until + samples;
            }
        }
        run.out += x.len() as u64;
        out.extend_from_slice(&x[self.heard_part(x.len() as u64)]);
        self.at += x.len() as u64;
    }

    /// Takes what the decoder gave.
    fn collect(&mut self) -> Result<()> {
        for piece in self.pieces.drain(..) {
            let x = same_rate(&piece, self.rate).ok_or(Error::Damaged)?;
            if let Some(run) = &mut self.run {
                run.got += x.len() as u64;
            }
            self.ready.push_back(x);
        }
        Ok(())
    }

    /// The decoder gave up: goes on behind the frame it failed on, which is the
    /// first one that did not come out.
    fn mend(&mut self, failed: Failed) -> Result<()> {
        let Some(run) = self.run.take() else {
            return Ok(());
        };
        self.damaged = true;
        match failed {
            Failed::Frame => self.bad += 1,
            Failed::Stuck => self.stuck += 1,
        }
        if self.bad > MOST_DAMAGED || self.stuck >= MOST_STUCK {
            return Err(Error::Damaged);
        }
        let done = usize::try_from(run.got / self.per_frame).unwrap_or(usize::MAX);
        let behind = run.first.saturating_add(done).saturating_add(1);
        self.next = behind.min(self.next.max(run.first + 1));
        Ok(())
    }

    /// Takes out what is still inside.
    fn close(&mut self) -> Result<()> {
        if let Some(run) = &mut self.run {
            match run.decoder.end(&mut self.pieces) {
                Ok(()) => self.ended = true,
                Err(failed) => self.failed = Some(failed),
            }
        }
        self.collect()
    }

    /// The decoder has given everything. What is missing of it is silent.
    fn leave(&mut self) {
        self.ended = false;
        self.run = None;
        let last = self.next.checked_sub(1).and_then(|n| self.frames.get(n));
        let due = last.map_or(0, |f| f.time + self.per_frame);
        self.damaged |= due.saturating_sub(self.at) > 2 * self.per_frame;
        self.quiet = due;
    }

    /// Passes the frame in `bytes`, which is the next one.
    fn feed(&mut self, frame: Frame) -> Result<()> {
        if self.run.is_none() {
            if self.at < frame.time {
                self.quiet = frame.time;
                return Ok(());
            }
            let decoder = (self.make)(&self.config).ok_or(Error::NeedsPlatform)?;
            self.run = Some(Run {
                decoder,
                first: self.next,
                got: 0,
                out: 0,
                gaps: VecDeque::new(),
            });
        }
        let Some(run) = &mut self.run else {
            return Ok(());
        };
        let inside = (self.next - run.first) as u64;
        if inside > 0 {
            let before = self.frames[self.next - 1].time + self.per_frame;
            if frame.time > before {
                let gap = (inside * self.per_frame, frame.time - before);
                run.gaps.push_back(gap);
            }
        }
        self.next += 1;
        self.failed = run.decoder.put(&self.bytes, &mut self.pieces).err();
        self.collect()?;
        let done = self.run.as_ref().map_or(0, |r| r.got / self.per_frame);
        if self.failed.is_none() && inside.saturating_sub(done) > MOST_INSIDE {
            self.failed = Some(Failed::Stuck);
        }
        Ok(())
    }
}

/// Whether a frame ends with the data of an upper half: an encoder that does not
/// say so in the settings puts it into a fill element right before the end of
/// the frame (ISO 14496-3, `EXT_SBR_DATA` with or without CRC).
fn carries_upper_half(block: &[u8]) -> bool {
    let all = block.len() * 8;
    let bits = |at: usize, n: usize| -> Option<u32> {
        let bit = |i: usize| u32::from(block[i / 8] >> (7 - i % 8) & 1);
        (at + n <= all).then(|| (at..at + n).fold(0, |v, i| v << 1 | bit(i)))
    };
    // The end element (seven) and then up to seven bits to the end of the byte.
    // Empty fill elements may come between.
    let ends = (0..8).filter_map(|pad| all.checked_sub(pad + 3));
    let ends = ends.filter(|end| bits(*end, 3) == Some(7)).flat_map(|end| {
        let empty = |at: &usize| {
            at.checked_sub(7)
                .filter(|at| bits(*at, 7) == Some(0b110_0000))
        };
        std::iter::successors(Some(end), empty).take(4)
    });
    ends.into_iter().any(|end| {
        // A fill element (six) of `count` bytes: four bits for the count, and
        // eight more when that is fifteen or more.
        (1..270usize).any(|count| {
            let long = count >= 15;
            let head = if long { 15 } else { 7 };
            let Some(at) = end.checked_sub(count * 8 + head) else {
                return false;
            };
            let counted = if long {
                bits(at + 3, 4) == Some(15) && bits(at + 7, 8) == Some(count as u32 - 14)
            } else {
                bits(at + 3, 4) == Some(count as u32)
            };
            bits(at, 3) == Some(6) && counted && matches!(bits(at + head, 4), Some(13 | 14))
        })
    })
}

/// `None`: the sound goes on at a rate that has nothing to do with the first one.
fn same_rate(piece: &Piece, rate: u32) -> Option<Vec<f32>> {
    let x = &piece.samples;
    if piece.rate == rate {
        Some(x.clone())
    } else if piece.rate > 0 && rate.is_multiple_of(piece.rate) {
        // Until it finds the upper half, a decoder may give half of the rate.
        let times = (rate / piece.rate) as usize;
        Some(
            x.iter()
                .flat_map(|v| std::iter::repeat_n(*v, times))
                .collect(),
        )
    } else if piece.rate.is_multiple_of(rate) {
        Some(
            x.iter()
                .step_by((piece.rate / rate) as usize)
                .copied()
                .collect(),
        )
    } else {
        None
    }
}

impl Sound for Aac {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn channels(&self) -> u32 {
        self.config.channels
    }

    fn length(&self) -> Option<u64> {
        Some(self.heard.1 - self.heard.0)
    }

    fn is_damaged(&self) -> bool {
        self.damaged
    }

    fn seek(&mut self, to: u64) -> Result<u64> {
        let place = self.heard.0.saturating_add(to);
        let frame = self.frames.partition_point(|f| f.time <= place);
        self.next = frame.saturating_sub(1 + WARM);
        self.at = match self.next {
            0 => 0,
            next => self.frames[next].time,
        };
        self.run = None;
        (self.ended, self.failed) = (false, None);
        self.ready.clear();
        self.quiet = 0;
        // It may be asked for one stretch after the other, and for the same one again.
        (self.bad, self.stuck) = (0, 0);
        Ok(self.at.saturating_sub(self.heard.0))
    }

    /// One step of what there is to do: the silence, then what came out, and only
    /// then what becomes of the decoder, or the next frame.
    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        if self.at >= self.heard.1 {
            self.run = None;
            return Ok(false);
        }
        if self.at < self.quiet {
            self.wait(out);
        } else if let Some(x) = self.ready.pop_front() {
            self.give(x, out);
        } else if let Some(failed) = self.failed.take() {
            self.mend(failed)?;
        } else if self.ended {
            self.leave();
        } else if let Some(frame) = self.frames.get(self.next).copied() {
            let sane = (1..=MAX_FRAME).contains(&frame.size);
            if sane && self.load(frame)? {
                self.feed(frame)?;
            } else if self.run.is_some() {
                self.close()?;
            } else if sane {
                // The file ends here.
                return Err(Error::Damaged);
            } else {
                self.damaged = true;
                self.next += 1;
            }
        } else if self.run.is_some() {
            self.close()?;
        } else {
            // The last frames were damaged.
            self.quiet = self.heard.1;
        }
        Ok(true)
    }
}

// ---- bare frames -----------------------------------------------------------

const PER_FRAME: u64 = 1024;
/// How far the next frame is looked for behind damage.
const LOOK: u64 = 1 << 20;
const PIECE: usize = 1 << 16;

/// Reads a few bytes here and there without asking the file each time.
struct Window<'a, S> {
    from: &'a mut S,
    start: u64,
    piece: Vec<u8>,
}

impl<S: Source> Window<'_, S> {
    /// Fewer than `n` at the end of the file.
    fn bytes(&mut self, at: u64, n: usize) -> Result<&[u8]> {
        let inside = |w: &Self| at >= w.start && at + n as u64 <= w.start + w.piece.len() as u64;
        if !inside(self) {
            self.piece.resize(PIECE, 0);
            let filled = read_up_to(self.from, at, &mut self.piece)?;
            self.piece.truncate(filled);
            self.start = at;
        }
        let from = (at - self.start) as usize;
        let to = (from + n).min(self.piece.len());
        Ok(self.piece.get(from..to).unwrap_or(&[]))
    }
}

struct Head {
    /// With the head itself.
    size: u32,
    head: u32,
    rate: u32,
    channels: u32,
    settings: [u8; 2],
}

fn head(b: &[u8]) -> Option<Head> {
    if b.len() < 7 || b[0] != 0xff || b[1] & 0xf6 != 0xf0 {
        return None;
    }
    let rate = b[2] >> 2 & 15;
    let channels = (b[2] & 1) << 2 | b[3] >> 6;
    let size = u32::from(b[3] & 3) << 11 | u32::from(b[4]) << 3 | u32::from(b[5]) >> 5;
    let head = if b[1] & 1 == 0 { 9 } else { 7 };
    (size >= head).then_some(())?;
    Some(Head {
        size,
        head,
        rate: *mp4::AAC_RATES.get(usize::from(rate))?,
        channels: u32::from(channels),
        settings: [
            ((b[2] >> 6) + 1) << 3 | rate >> 1,
            rate << 7 | channels << 3,
        ],
    })
}

fn bare_track(from: &mut impl Source) -> Result<Track> {
    let end = from.seek(SeekFrom::End(0)).map_err(Error::reading)?;
    let mut at = super::behind_tag(from)?;
    let mut window = Window {
        from,
        start: 0,
        piece: Vec::new(),
    };
    let first = head(window.bytes(at, 7)?).ok_or(Error::Damaged)?;
    let mut frames = Vec::new();
    let mut damaged = false;
    while let Some(frame) = next_frame(&mut window, at, end)? {
        let (found, frame) = frame;
        damaged |= found != at;
        if frames.len() == MAX_FRAMES {
            return Err(Error::TooLong);
        }
        at = found + u64::from(frame.size);
        if at > end {
            damaged = true;
            break;
        }
        frames.push(Frame {
            at: found + u64::from(frame.head),
            time: frames.len() as u64 * PER_FRAME,
            size: frame.size - frame.head,
        });
    }
    let clock = first.rate;
    if frames.len() as u64 * PER_FRAME / u64::from(clock) > MAX_SECONDS {
        return Err(Error::TooLong);
    }
    Ok(Track {
        config: Config {
            settings: first.settings.to_vec(),
            rate: first.rate,
            channels: if first.channels == 0 {
                2
            } else {
                first.channels
            },
            alone: false,
        },
        clock,
        skip: 0.0,
        heard: None,
        frames,
        damaged,
    })
}

/// The frame at `from`, or the next one behind damage: two in a row, because a
/// single one may be a chance.
fn next_frame<S: Source>(
    window: &mut Window<'_, S>,
    from: u64,
    end: u64,
) -> Result<Option<(u64, Head)>> {
    for at in from..from.saturating_add(LOOK).min(end) {
        let Some(frame) = head(window.bytes(at, 7)?) else {
            continue;
        };
        let after = at + u64::from(frame.size);
        if at == from || after == end || head(window.bytes(after, 7)?).is_some() {
            return Ok(Some((at, frame)));
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frames(file: &[u8]) -> Vec<&[u8]> {
        let mut at = 0;
        let mut frames = Vec::new();
        while let Some(head) = file.get(at..at + 7) {
            let size = usize::from(head[3] & 3) << 11
                | usize::from(head[4]) << 3
                | usize::from(head[5] >> 5);
            let skip = if head[1] & 1 == 0 { 9 } else { 7 };
            frames.extend(file.get(at + skip..at + size));
            at += size.max(7);
        }
        frames
    }

    #[test]
    fn an_upper_half_is_seen_in_the_frames() {
        let share = |file: &[u8]| {
            let all = frames(file);
            let carry = all.iter().filter(|f| carries_upper_half(f)).count();
            (carry, all.len())
        };
        let (carry, all) = share(include_bytes!("../../tests/fixtures/high.aac"));
        assert!(all > 70 && carry * 20 >= all * 19, "{carry} of {all}");
        for file in [
            &include_bytes!("../../tests/fixtures/low.aac")[..],
            include_bytes!("../../tests/fixtures/bare.aac"),
        ] {
            let (carry, all) = share(file);
            assert!(all > 70 && carry * 20 < all, "{carry} of {all}");
        }
        // Frames that are no frames.
        for n in 0..300u32 {
            let noise: Vec<u8> = (0..n)
                .map(|i| (i.wrapping_mul(2_654_435_761) >> 11) as u8)
                .collect();
            let _ = carries_upper_half(&noise);
        }
    }
}
