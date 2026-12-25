//! The sound files that can be opened here. AAC needs the system's decoder
//! ([`crate::system`]), which is called on phones. Elsewhere it is not opened:
//! on a computer Chromium decodes it and hands the samples over.
//!
//! The files come from anywhere. Nothing is read whole into memory, sizes in a
//! file are checked before they are believed, and a file that breaks off gives
//! what it has.

pub mod aac;
mod flac;
mod mp4;
mod raw;
mod vorbis;
mod wav;
mod webm;

use std::io::{self, ErrorKind, Read, Seek, SeekFrom};
use std::sync::{Arc, Mutex};

pub use raw::Raw;
use serde::Serialize;

use crate::mp3::Mp3;
use crate::opus_file::OpusFile;
use crate::{Error, Result, system};

/// The longest file from elsewhere that is opened. A few damaged bytes can claim
/// any length.
pub const MAX_SECONDS: u64 = 24 * 3600;
/// Our own recordings have no limit, and are told by their size: even pure
/// silence takes them twice as many bytes as this.
const OWN_BYTES_PER_SECOND: u64 = 100;
/// Rates outside this range are damage, not sound.
pub(crate) const RATES: std::ops::RangeInclusive<u32> = 4_000..=384_000;

pub trait Source: Read + Seek + Send {}
impl<T: Read + Seek + Send> Source for T {}

/// A file that its reader does not give back: this keeps another end of it.
#[derive(Clone)]
pub(crate) struct Shared(Arc<Mutex<Box<dyn Source>>>);

impl Shared {
    pub fn new(from: Box<dyn Source>) -> Self {
        Self(Arc::new(Mutex::new(from)))
    }

    fn with<T>(&self, work: impl FnOnce(&mut dyn Source) -> io::Result<T>) -> io::Result<T> {
        let mut from = self.0.lock().map_err(|_| ErrorKind::Other)?;
        work(&mut **from)
    }
}

impl Read for Shared {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.with(|from| from.read(buf))
    }
}

impl Seek for Shared {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        self.with(|from| from.seek(to))
    }
}

/// A sound that is decoded piece by piece, its channels mixed to one.
pub trait Sound: Send {
    /// Hz of the samples that come out.
    fn rate(&self) -> u32;
    /// Channels in the file.
    fn channels(&self) -> u32;
    /// Samples in all, when the file says so or they were counted.
    fn length(&self) -> Option<u64>;
    /// Parts in the middle are lost, and silent in what comes out.
    fn has_holes(&self) -> bool {
        false
    }
    /// As much is known so far. Some damage shows only when it is decoded.
    fn is_damaged(&self) -> bool {
        self.has_holes()
    }
    /// The exact length, counted where the file does not say it. The sound is
    /// somewhere else afterwards.
    fn measure(&mut self) -> Result<u64> {
        if let Some(length) = self.length() {
            return Ok(length);
        }
        let mut samples = self.seek(0)?;
        let mut x = Vec::new();
        while match self.read(&mut x) {
            Err(Error::Damaged) => false,
            other => other?,
        } {
            samples += x.len() as u64;
            x.clear();
        }
        Ok(samples + x.len() as u64)
    }
    /// Goes to a place at or before `to`, as close as it can, and returns it.
    /// FLAC begins again from the start. Bare numbers from a pipe cannot go back.
    fn seek(&mut self, to: u64) -> Result<u64>;
    /// Adds the next piece, perhaps an empty one. `false` at the end.
    /// [`Error::Damaged`] means that nothing more can be read.
    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Format {
    Wav,
    Mp3,
    Flac,
    OggVorbis,
    OggOpus,
    WebmOpus,
    /// MP4 or M4A with a lossless ALAC track.
    Mp4Alac,
    /// MP4, M4A or 3GP with an AAC track.
    Mp4Aac,
    /// Bare AAC frames (ADTS).
    Aac,
}

impl Format {
    /// It is one that [`open`] refuses here.
    #[must_use]
    pub fn needs_platform(self) -> bool {
        matches!(self, Format::Mp4Aac | Format::Aac) && system::aac().is_none()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub format: Format,
    /// `null` when only decoding would tell.
    pub duration_ms: Option<u64>,
    pub sample_rate: u32,
    pub channels: u32,
    pub needs_platform_decoder: bool,
    /// There are moving pictures beside the sound.
    pub video: bool,
    /// Parts in the middle are lost. A player passes over them, and is ahead of the time from there
    /// on: such a sound has to be converted.
    pub holes: bool,
}

/// Looks at the first bytes. The name of the file does not matter.
pub fn detect(from: &mut impl Source) -> Result<Format> {
    let mut head = [0u8; 64];
    let n = read_up_to(from, 0, &mut head)?;
    let head = &head[..n];
    if head.len() >= 12 && &head[8..12] == b"WAVE" && matches!(&head[..4], b"RIFF" | b"RF64") {
        return Ok(Format::Wav);
    }
    if head.starts_with(b"fLaC") {
        return Ok(Format::Flac);
    }
    if head.starts_with(b"OggS") {
        let body = head.get(27 + head.get(26).copied().unwrap_or(0) as usize..);
        return match body {
            Some(b) if b.starts_with(b"OpusHead") => Ok(Format::OggOpus),
            Some(b) if b.starts_with(b"\x01vorbis") => Ok(Format::OggVorbis),
            _ => Err(Error::Unsupported),
        };
    }
    if head.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
        return Ok(Format::WebmOpus);
    }
    let box_name = head.get(4..8).unwrap_or(b"");
    if [b"ftyp", b"moov", b"mdat", b"wide", b"free", b"skip"]
        .iter()
        .any(|n| *n == box_name)
    {
        return mp4::detect(from);
    }
    let after = behind_tag(from)?;
    let mut sync = [0u8; 4];
    let n = read_up_to(from, after, &mut sync)?;
    if n == 4 && &sync == b"fLaC" {
        return Ok(Format::Flac);
    }
    if n == 4 && sync[0] == 0xff && sync[1] & 0xf6 == 0xf0 {
        return Ok(Format::Aac);
    }
    if Mp3::is(from)? {
        return Ok(Format::Mp3);
    }
    Err(Error::Unsupported)
}

/// Opens a sound. `rate` is what the caller wants in the end: Opus decodes to
/// it directly, everything else comes out at its own rate.
pub fn open(mut from: Box<dyn Source>, rate: u32) -> Result<Box<dyn Sound>> {
    let format = detect(&mut from)?;
    let bytes = from.seek(SeekFrom::End(0)).map_err(Error::reading)?;
    from.seek(SeekFrom::Start(0)).map_err(Error::reading)?;
    let opus_rate = if [8_000, 12_000, 16_000, 24_000].contains(&rate) {
        rate
    } else {
        crate::RATE
    };
    let sound: Box<dyn Sound> = match format {
        Format::Wav => Box::new(wav::Wav::open(from)?),
        Format::Mp3 => Box::new(Mp3::open(from)?),
        Format::Flac => Box::new(flac::Flac::open(from)?),
        Format::OggVorbis => Box::new(vorbis::Vorbis::open(from)?),
        Format::OggOpus => Box::new(OpusFile::open(from, opus_rate)?),
        Format::WebmOpus => Box::new(webm::Webm::open(from, opus_rate)?),
        Format::Mp4Alac => Box::new(mp4::Alac::open(from)?),
        Format::Mp4Aac | Format::Aac => {
            let make = system::aac().ok_or(Error::NeedsPlatform)?;
            Box::new(aac::Aac::open(from, format == Format::Aac, make)?)
        }
    };
    if !RATES.contains(&sound.rate()) || sound.channels() == 0 {
        return Err(Error::Damaged);
    }
    let seconds = sound.length().unwrap_or(0) / u64::from(sound.rate());
    let whole = format == Format::OggOpus && seconds <= bytes / OWN_BYTES_PER_SECOND;
    if seconds > MAX_SECONDS && !whole {
        return Err(Error::TooLong);
    }
    Ok(sound)
}

/// What a file is, without decoding it.
pub fn probe(mut from: Box<dyn Source>) -> Result<Info> {
    let format = detect(&mut from)?;
    from.seek(SeekFrom::Start(0)).map_err(Error::reading)?;
    let mut video = matches!(format, Format::Mp4Aac | Format::Mp4Alac) && mp4::has_video(&mut from);
    let mut holes = false;
    let (rate, channels, length) = match format {
        Format::Mp4Aac if format.needs_platform() => mp4::aac_info(&mut from)?,
        Format::WebmOpus => {
            let sound = webm::Webm::open(from, crate::RATE)?;
            video = sound.has_video();
            (sound.rate(), sound.channels(), sound.length())
        }
        Format::Aac if format.needs_platform() => adts_info(&mut from)?,
        _ => {
            let sound = open(from, crate::RATE)?;
            holes = sound.has_holes();
            (sound.rate(), sound.channels(), sound.length())
        }
    };
    Ok(Info {
        format,
        duration_ms: length.map(|n| crate::resample::scaled(n, 1000, u64::from(rate.max(1)))),
        sample_rate: rate,
        channels,
        needs_platform_decoder: format.needs_platform(),
        video,
        holes,
    })
}

/// The sound of old phones and of calls, which is not opened: for telling so.
pub fn is_amr(from: &mut impl Source) -> bool {
    let mut head = [0u8; 5];
    let bare = read_up_to(from, 0, &mut head).is_ok_and(|n| head[..n] == *b"#!AMR");
    bare || mp4::is_amr(from)
}

/// Sound that its seller has locked, which is not opened either.
pub fn is_locked(from: &mut impl Source) -> bool {
    mp4::is_locked(from)
}

/// Where the sound begins: an ID3 tag can stand before MP3, AAC and even FLAC.
fn behind_tag(from: &mut impl Source) -> Result<u64> {
    let mut b = [0u8; 10];
    if read_up_to(from, 0, &mut b)? < 10 || !b.starts_with(b"ID3") {
        return Ok(0);
    }
    let size = b[6..].iter().fold(0u64, |n, b| n << 7 | u64::from(b & 127));
    Ok(10 + size + if b[5] & 0x10 != 0 { 10 } else { 0 })
}

/// Rate and channels of the first ADTS frame. Only decoding tells the length.
fn adts_info(from: &mut impl Source) -> Result<(u32, u32, Option<u64>)> {
    let after = behind_tag(from)?;
    let mut buf = [0u8; 4];
    let n = read_up_to(from, after, &mut buf)?;
    if n < 4 {
        return Err(Error::Damaged);
    }
    let rate = mp4::AAC_RATES.get((buf[2] >> 2 & 15) as usize).copied();
    let channels = u32::from(buf[2] & 1) << 2 | u32::from(buf[3] >> 6);
    Ok((rate.ok_or(Error::Damaged)?, channels.max(1), None))
}

/// Reads as much of `buf` as the file has at this place.
pub(crate) fn read_up_to(from: &mut impl Source, at: u64, buf: &mut [u8]) -> Result<usize> {
    from.seek(SeekFrom::Start(at)).map_err(Error::reading)?;
    let mut n = 0;
    while n < buf.len() {
        match from.read(&mut buf[n..]) {
            Ok(0) => break,
            Ok(k) => n += k,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
            Err(e) => return Err(Error::Io(e)),
        }
    }
    Ok(n)
}

/// Adds interleaved samples mixed to one channel.
pub(crate) fn mix(x: &[f32], channels: usize, out: &mut Vec<f32>) {
    if channels <= 1 {
        out.extend_from_slice(x);
    } else {
        let share = 1.0 / channels as f32;
        out.extend(
            x.chunks_exact(channels)
                .map(|f| f.iter().sum::<f32>() * share),
        );
    }
}
