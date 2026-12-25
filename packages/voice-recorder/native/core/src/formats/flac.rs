use std::io::{Read, Seek, SeekFrom};

use super::{Shared, Sound, Source};
use crate::{Error, Result};

pub struct Flac {
    from: Shared,
    start: u64,
    reader: claxon::FlacReader<Shared>,
    /// Nothing was read since it was opened.
    fresh: bool,
    rate: u32,
    channels: u32,
    scale: f32,
    length: Option<u64>,
    block: Vec<i32>,
}

fn error(e: claxon::Error) -> Error {
    match e {
        claxon::Error::IoError(e) => Error::reading(e),
        _ => Error::Damaged,
    }
}

fn reader(from: &Shared, start: u64) -> Result<claxon::FlacReader<Shared>> {
    let mut from = from.clone();
    from.seek(SeekFrom::Start(start)).map_err(Error::reading)?;
    claxon::FlacReader::new(from).map_err(error)
}

impl Flac {
    pub fn open(from: Box<dyn Source>) -> Result<Self> {
        let mut from = Shared::new(from);
        // The sound begins after an ID3 tag, when someone put one there.
        let mut head = [0u8; 10];
        from.read_exact(&mut head).map_err(Error::reading)?;
        let start = if head.starts_with(b"ID3") {
            10 + head[6..]
                .iter()
                .fold(0u64, |n, b| n << 7 | u64::from(b & 127))
        } else {
            0
        };
        let reader = reader(&from, start)?;
        let info = reader.streaminfo();
        if !(1..=32).contains(&info.bits_per_sample) || info.channels == 0 {
            return Err(Error::Damaged);
        }
        Ok(Self {
            rate: info.sample_rate,
            channels: info.channels,
            scale: 1.0 / (1u64 << (info.bits_per_sample - 1)) as f32 / info.channels as f32,
            length: info.samples,
            from,
            start,
            fresh: true,
            reader,
            block: Vec::new(),
        })
    }
}

impl Sound for Flac {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn channels(&self) -> u32 {
        self.channels
    }

    fn length(&self) -> Option<u64> {
        self.length
    }

    fn seek(&mut self, _: u64) -> Result<u64> {
        if !self.fresh {
            self.reader = reader(&self.from, self.start)?;
        }
        self.fresh = true;
        Ok(0)
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        self.fresh = false;
        let buf = std::mem::take(&mut self.block);
        let Some(block) = self.reader.blocks().read_next_or_eof(buf).map_err(error)? else {
            return Ok(false);
        };
        out.extend((0..block.duration()).map(|i| {
            (0..block.channels())
                .map(|c| block.sample(c, i) as f32)
                .sum::<f32>()
                * self.scale
        }));
        self.block = block.into_buffer();
        Ok(true)
    }
}
