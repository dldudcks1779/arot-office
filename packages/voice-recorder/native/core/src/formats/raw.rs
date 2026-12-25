//! Bare numbers, such as what the system's AAC decoder hands over.

use std::io::{ErrorKind, Read};

use super::{Sound, mix};
use crate::{Error, Result};

const PIECE: usize = 1 << 16;

pub struct Raw {
    from: Box<dyn Read + Send>,
    float: bool,
    rate: u32,
    channels: u32,
    buf: Vec<u8>,
    values: Vec<f32>,
}

impl Raw {
    /// Little-endian 16-bit numbers, or 32-bit floating point. Channels lie one
    /// after another.
    pub fn new(from: Box<dyn Read + Send>, float: bool, rate: u32, channels: u32) -> Result<Self> {
        if !super::RATES.contains(&rate) || !(1..=64).contains(&channels) {
            return Err(Error::Unsupported);
        }
        Ok(Self {
            from,
            float,
            rate,
            channels,
            buf: Vec::new(),
            values: Vec::new(),
        })
    }
}

impl Sound for Raw {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn channels(&self) -> u32 {
        self.channels
    }

    fn length(&self) -> Option<u64> {
        None
    }

    fn seek(&mut self, _: u64) -> Result<u64> {
        Ok(0)
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        let have = self.buf.len();
        self.buf.resize(have + PIECE, 0);
        let got = loop {
            match self.from.read(&mut self.buf[have..]) {
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                other => break other?,
            }
        };
        self.buf.truncate(have + got);
        let size = if self.float { 4 } else { 2 };
        // A pipe cuts anywhere, also through a number.
        let whole = self.buf.len() - self.buf.len() % (size * self.channels as usize);
        self.values.clear();
        if self.float {
            let (x, _) = self.buf[..whole].as_chunks::<4>();
            self.values.extend(
                x.iter()
                    .map(|b| f32::from_le_bytes(*b))
                    .map(|v| if v.is_finite() { v } else { 0.0 }),
            );
        } else {
            let (x, _) = self.buf[..whole].as_chunks::<2>();
            self.values.extend(
                x.iter()
                    .map(|b| f32::from(i16::from_le_bytes(*b)) / 32_768.0),
            );
        }
        self.buf.drain(..whole);
        mix(&self.values, self.channels as usize, out);
        Ok(got > 0)
    }
}
