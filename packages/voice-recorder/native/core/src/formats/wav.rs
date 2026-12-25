//! WAV with plain numbers: 8 to 32 bits, or floating point.

use std::io::{BufReader, Read, Seek, SeekFrom};

use super::{Sound, Source, mix};
use crate::{Error, Result};

/// Frames decoded at a time.
const PIECE: u64 = 4096;
const FLOAT: u16 = 3;
/// Real files have a handful before the sound.
const MAX_CHUNKS: usize = 1_000;
const EXTENSIBLE: u16 = 0xfffe;

pub struct Wav {
    from: BufReader<Box<dyn Source>>,
    rate: u32,
    channels: u16,
    bytes: u16,
    float: bool,
    data: u64,
    frames: u64,
    at: u64,
    raw: Vec<u8>,
    values: Vec<f32>,
}

impl Wav {
    pub fn open(from: Box<dyn Source>) -> Result<Self> {
        let mut from = BufReader::with_capacity(1 << 16, from);
        let file = from.seek(SeekFrom::End(0)).map_err(Error::reading)?;
        let mut at = 12u64;
        let mut format: Option<[u8; 40]> = None;
        // A 64-bit size, in files that outgrew the 32-bit one.
        let mut long = None;
        for _ in 0..MAX_CHUNKS {
            let mut head = [0u8; 8];
            from.seek(SeekFrom::Start(at)).map_err(Error::reading)?;
            from.read_exact(&mut head).map_err(Error::reading)?;
            let size = u64::from(u32::from_le_bytes([head[4], head[5], head[6], head[7]]));
            let body = at + 8;
            match &head[..4] {
                b"fmt " => {
                    let mut f = [0u8; 40];
                    let n = size.min(40) as usize;
                    from.read_exact(&mut f[..n]).map_err(Error::reading)?;
                    format = Some(f);
                }
                b"ds64" => {
                    let mut f = [0u8; 16];
                    from.read_exact(&mut f).map_err(Error::reading)?;
                    let n = f[8..]
                        .iter()
                        .rev()
                        .fold(0u64, |n, b| n << 8 | u64::from(*b));
                    long = Some(n);
                }
                b"data" => {
                    let f = format.ok_or(Error::Damaged)?;
                    // A recorder that was cut off leaves zero or the largest
                    // number here; then the sound goes on to the end.
                    let size = match size {
                        0xffff_ffff => long.unwrap_or(u64::MAX),
                        0 => u64::MAX,
                        n => n,
                    };
                    return Self::new(from, &f, body, size.min(file.saturating_sub(body)));
                }
                _ => {}
            }
            at = body + size + (size & 1);
        }
        Err(Error::Damaged)
    }

    fn new(from: BufReader<Box<dyn Source>>, f: &[u8; 40], data: u64, size: u64) -> Result<Self> {
        let word = |i: usize| u16::from_le_bytes([f[i], f[i + 1]]);
        let kind = match word(0) {
            EXTENSIBLE => word(24),
            k => k,
        };
        let channels = word(2);
        let bytes = word(14).div_ceil(8);
        let fits = match kind {
            1 => (1..=4).contains(&bytes),
            FLOAT => bytes == 4 || bytes == 8,
            _ => return Err(Error::Unsupported),
        };
        if !fits || channels == 0 || channels > 64 {
            return Err(Error::Damaged);
        }
        Ok(Self {
            from,
            rate: u32::from_le_bytes([f[4], f[5], f[6], f[7]]),
            channels,
            bytes,
            float: kind == FLOAT,
            data,
            frames: size / u64::from(bytes * channels),
            at: 0,
            raw: Vec::new(),
            values: Vec::new(),
        })
    }
}

fn number(b: &[u8], float: bool) -> f32 {
    match (b, float) {
        ([a, b, c, d], true) => f32::from_le_bytes([*a, *b, *c, *d]),
        ([a, b, c, d, e, f, g, h], true) => {
            f64::from_le_bytes([*a, *b, *c, *d, *e, *f, *g, *h]) as f32
        }
        // One byte is unsigned, all longer ones are signed.
        ([a], _) => (f32::from(*a) - 128.0) / 128.0,
        ([a, b], _) => f32::from(i16::from_le_bytes([*a, *b])) / 32_768.0,
        ([a, b, c], _) => i32::from_le_bytes([0, *a, *b, *c]) as f32 / 2_147_483_648.0,
        ([a, b, c, d], _) => i32::from_le_bytes([*a, *b, *c, *d]) as f32 / 2_147_483_648.0,
        _ => 0.0,
    }
}

impl Sound for Wav {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn channels(&self) -> u32 {
        u32::from(self.channels)
    }

    fn length(&self) -> Option<u64> {
        Some(self.frames)
    }

    fn seek(&mut self, to: u64) -> Result<u64> {
        self.at = to.min(self.frames);
        let at = self.data + self.at * u64::from(self.bytes * self.channels);
        self.from
            .seek(SeekFrom::Start(at))
            .map_err(Error::reading)?;
        Ok(self.at)
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        if self.at == 0 {
            self.seek(0)?;
        }
        let n = PIECE.min(self.frames - self.at);
        if n == 0 {
            return Ok(false);
        }
        self.raw
            .resize(n as usize * usize::from(self.bytes * self.channels), 0);
        self.from
            .read_exact(&mut self.raw)
            .map_err(Error::reading)?;
        self.at += n;
        self.values.clear();
        let float = self.float;
        self.values.extend(
            self.raw
                .chunks_exact(usize::from(self.bytes))
                .map(|b| number(b, float))
                .map(|v| if v.is_finite() { v } else { 0.0 }),
        );
        mix(&self.values, usize::from(self.channels), out);
        Ok(true)
    }
}
