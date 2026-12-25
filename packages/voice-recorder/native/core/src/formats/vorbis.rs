use std::io::{Seek, SeekFrom};

use lewton::VorbisError;
use lewton::inside_ogg::OggStreamReader;
use lewton::samples::InterleavedSamples;

use super::{Shared, Sound, Source, mix};
use crate::ogg::Pages;
use crate::{Error, Result};

/// How far before the goal a jump lands, and how much earlier each further try.
/// Pages say where they end, and rarely hold more than a second.
const BACK_SECONDS: u64 = 2;
const TRIES: u64 = 3;

pub struct Vorbis {
    from: Shared,
    reader: OggStreamReader<Shared>,
    rate: u32,
    channels: u32,
    length: Option<u64>,
    /// What the file counts where its first sample lies. Found at the first jump.
    origin: Option<u64>,
    /// Nothing was read since it was opened.
    fresh: bool,
    /// Decoded on the way to a place.
    ready: Vec<f32>,
}

fn error(e: VorbisError) -> Error {
    match e {
        VorbisError::OggError(lewton::OggReadError::ReadError(e)) => Error::reading(e),
        _ => Error::Damaged,
    }
}

fn reader(from: &Shared) -> Result<OggStreamReader<Shared>> {
    let mut from = from.clone();
    from.seek(SeekFrom::Start(0)).map_err(Error::reading)?;
    OggStreamReader::new(from).map_err(error)
}

impl Vorbis {
    pub fn open(from: Box<dyn Source>) -> Result<Self> {
        let mut from = Shared::new(from);
        let last = Pages::new(&mut from)?.last()?;
        let reader = reader(&from)?;
        Ok(Self {
            rate: reader.ident_hdr.audio_sample_rate,
            channels: u32::from(reader.ident_hdr.audio_channels),
            length: last
                .filter(|p| p.serial == reader.stream_serial())
                .and_then(|p| p.granule),
            from,
            reader,
            origin: None,
            fresh: true,
            ready: Vec::new(),
        })
    }

    /// Back to the start.
    fn rewind(&mut self) -> Result<()> {
        if !self.fresh {
            self.reader = reader(&self.from)?;
        }
        self.fresh = true;
        self.ready.clear();
        Ok(())
    }

    fn packet(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        self.fresh = false;
        let Some(x) = self
            .reader
            .read_dec_packet_generic::<InterleavedSamples<f32>>()
            .map_err(error)?
        else {
            return Ok(false);
        };
        mix(&x.samples, self.channels as usize, out);
        Ok(true)
    }

    /// Decodes into `ready` until a page says where it ends. Returns what the
    /// file counts at the first of those samples.
    fn find_place(&mut self) -> Result<Option<u64>> {
        let mut x = std::mem::take(&mut self.ready);
        x.clear();
        let mut end = None;
        while end.is_none() && self.packet(&mut x)? {
            end = self.reader.get_last_absgp();
        }
        self.ready = x;
        Ok(end.and_then(|end| end.checked_sub(self.ready.len() as u64)))
    }

    /// The place that was found at or before `to`. `None`: only from the start.
    fn jump(&mut self, to: u64) -> Result<Option<u64>> {
        let step = BACK_SECONDS * u64::from(self.rate);
        if to <= 2 * step {
            return Ok(None);
        }
        let origin = match self.origin {
            Some(origin) => origin,
            None => {
                self.rewind()?;
                let origin = self.find_place()?.unwrap_or(0);
                *self.origin.insert(origin)
            }
        };
        for tries in 1..=TRIES {
            let goal = to.saturating_sub(tries * step);
            if goal < step {
                break;
            }
            self.reader.seek_absgp_pg(goal + origin).map_err(error)?;
            let place = self.find_place()?.and_then(|p| p.checked_sub(origin));
            if place.is_some_and(|p| p <= to) {
                return Ok(place);
            }
        }
        Ok(None)
    }
}

impl Sound for Vorbis {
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
        match self.jump(to) {
            Ok(Some(place)) => return Ok(place),
            Err(Error::Io(e)) => return Err(Error::Io(e)),
            _ => {}
        }
        self.rewind()?;
        Ok(0)
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        if !self.ready.is_empty() {
            out.append(&mut self.ready);
            return Ok(true);
        }
        self.packet(out)
    }
}
