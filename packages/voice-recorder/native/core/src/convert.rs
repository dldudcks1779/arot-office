//! One pass over a sound: 16 kHz for the transcription, Opus to listen to.

use std::io::Write;

use crate::formats::{MAX_SECONDS, Sound};
use crate::opus_file::OpusWriter;
use crate::resample::Resampler;
use crate::{Error, RATE, Result};

/// The rate the speech models take.
pub const SPEECH_RATE: u32 = 16_000;

/// Where the sound goes. Either may be left out.
pub struct Sink<'a> {
    speech: Option<(Resampler, &'a mut dyn Write)>,
    opus: Option<(Resampler, OpusWriter, &'a mut dyn Write)>,
    taken: u64,
    out: Vec<f32>,
    bytes: Vec<u8>,
}

impl<'a> Sink<'a> {
    /// `rate` is that of the samples to come.
    pub fn new(
        rate: u32,
        speech: Option<&'a mut dyn Write>,
        opus: Option<&'a mut dyn Write>,
        complexity: i32,
    ) -> Result<Self> {
        let opus = match opus {
            Some(to) => Some((
                Resampler::new(rate, RATE),
                OpusWriter::new(1, complexity)?,
                to,
            )),
            None => None,
        };
        Ok(Self {
            speech: speech.map(|to| (Resampler::new(rate, SPEECH_RATE), to)),
            opus,
            taken: 0,
            out: Vec::new(),
            bytes: Vec::new(),
        })
    }

    pub fn push(&mut self, x: &[f32]) -> Result<()> {
        self.taken += x.len() as u64;
        if let Some((r, to)) = &mut self.speech {
            r.push(x, &mut self.out);
            write_s16(&mut self.out, &mut self.bytes, *to)?;
        }
        if let Some((r, w, to)) = &mut self.opus {
            r.push(x, &mut self.out);
            w.push(&self.out)?;
            self.out.clear();
            to.write_all(&w.out)?;
            w.out.clear();
        }
        Ok(())
    }

    /// Ends both, and returns how many samples went in.
    pub fn finish(mut self) -> Result<u64> {
        if let Some((r, to)) = &mut self.speech {
            r.finish(&mut self.out);
            write_s16(&mut self.out, &mut self.bytes, *to)?;
            to.flush()?;
        }
        if let Some((r, w, to)) = &mut self.opus {
            r.finish(&mut self.out);
            w.push(&self.out)?;
            w.finish()?;
            to.write_all(&w.out)?;
            to.flush()?;
        }
        Ok(self.taken)
    }
}

#[must_use]
pub fn to_s16(v: f32) -> i16 {
    (v * 32_768.0).round().clamp(-32_768.0, 32_767.0) as i16
}

/// Writes the samples and empties both buffers.
fn write_s16(x: &mut Vec<f32>, bytes: &mut Vec<u8>, to: &mut dyn Write) -> Result<()> {
    bytes.extend(x.iter().flat_map(|v| to_s16(*v).to_le_bytes()));
    to.write_all(bytes)?;
    bytes.clear();
    x.clear();
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Converted {
    /// Samples at the rate of the sound that was read.
    pub samples: u64,
    /// The file broke off or held damaged parts; what could be read is there.
    pub damaged: bool,
}

/// Decodes a whole sound into `sink`. Damage ends it early but loses nothing
/// that came before.
pub fn convert(sound: &mut dyn Sound, mut sink: Sink<'_>) -> Result<Converted> {
    let mut x = Vec::new();
    let mut damaged = false;
    // A length that is known was looked at when the sound was opened.
    let most = sound.length().unwrap_or(0);
    let most = most.max(MAX_SECONDS * u64::from(sound.rate()));
    loop {
        x.clear();
        match sound.read(&mut x) {
            Ok(true) if sink.taken > most => return Err(Error::TooLong),
            Ok(true) => sink.push(&x)?,
            Ok(false) => break,
            Err(Error::Damaged) => {
                damaged = true;
                break;
            }
            Err(e) => return Err(e),
        }
    }
    damaged |= sound.is_damaged();
    let samples = sink.finish()?;
    if samples == 0 {
        return Err(Error::Damaged);
    }
    // Half a second of doubt: the length in a file is often rounded.
    let near = samples + u64::from(sound.rate() / 2);
    damaged |= sound.length().is_some_and(|n| near < n);
    Ok(Converted { samples, damaged })
}
