//! The one place that knows which Opus library is used.

use opus::{Application, Bitrate, Channels};

use crate::{Error, RATE, Result};

/// 20 ms, the length of every packet this crate writes.
pub const FRAME: usize = RATE as usize / 50;
/// The longest packet Opus allows, 120 ms.
pub const MAX_FRAME: usize = RATE as usize * 120 / 1000;
const BITS_PER_SECOND: i32 = 32_000;
const MAX_PACKET: usize = 1500;

pub struct Encoder(opus::Encoder);

impl Encoder {
    /// Mono speech at 32 kbps. `complexity` is 0 to 10: 10 on a computer, 5 on
    /// a phone.
    pub fn new(complexity: i32) -> Result<Self> {
        let make = || {
            let mut e = opus::Encoder::new(RATE, Channels::Mono, Application::Voip)?;
            e.set_bitrate(Bitrate::Bits(BITS_PER_SECOND))?;
            e.set_complexity(complexity)?;
            Ok::<_, opus::Error>(e)
        };
        make().map(Encoder).map_err(|_| Error::Unsupported)
    }

    /// How many samples the sound comes out late.
    pub fn delay(&mut self) -> u16 {
        // Every libopus since 1.0 answers 312 for this setting.
        self.0
            .get_lookahead()
            .ok()
            .and_then(|n| u16::try_from(n).ok())
            .unwrap_or(312)
    }

    /// One packet from exactly [`FRAME`] samples.
    pub fn encode(&mut self, frame: &[f32]) -> Result<Vec<u8>> {
        self.0
            .encode_vec_float(frame, MAX_PACKET)
            .map_err(|_| Error::Damaged)
    }
}

pub struct Decoder {
    inner: opus::Decoder,
    buf: Vec<f32>,
}

impl Decoder {
    /// Opus decodes straight to 8, 12, 16, 24 or 48 kHz.
    pub fn new(rate: u32, gain: i16) -> Result<Self> {
        let mut inner = opus::Decoder::new(rate, Channels::Mono).map_err(|_| Error::Unsupported)?;
        if gain != 0 {
            inner
                .set_gain(i32::from(gain))
                .map_err(|_| Error::Damaged)?;
        }
        Ok(Self {
            inner,
            buf: vec![0.0; MAX_FRAME * rate as usize / RATE as usize],
        })
    }

    pub fn decode(&mut self, packet: &[u8]) -> Result<&[f32]> {
        if packet.is_empty() {
            return Err(Error::Damaged);
        }
        let n = self
            .inner
            .decode_float(packet, &mut self.buf, false)
            .map_err(|_| Error::Damaged)?;
        Ok(&self.buf[..n.min(self.buf.len())])
    }
}

/// The length of a packet in samples of [`RATE`], zero when it is not one.
#[must_use]
pub fn packet_samples(packet: &[u8]) -> u64 {
    if packet.is_empty() {
        return 0;
    }
    opus::packet::get_nb_samples(packet, RATE).map_or(0, |n| n as u64)
}

#[must_use]
pub fn library() -> &'static str {
    opus::version()
}
