//! A stretch of note time out of the sounds of a note, one after another. It
//! jumps to the place instead of reading from the start, and gives the same
//! samples as reading from the start would.

use crate::formats::Sound;
use crate::resample::{Resampler, ratio};
use crate::{Error, Result};

const PIECE: usize = 1 << 14;

/// Opens the sounds one at a time, as they are needed.
pub type Open<'a> = &'a mut dyn FnMut(usize) -> Result<Box<dyn Sound>>;

/// Gives `give` the samples at `rate` from `from_ms` up to `to_ms`. What lies
/// behind the end of the last sound is left out. `lengths` are the exact
/// lengths of the sounds in samples, each with its rate.
pub fn range(
    lengths: &[(u64, u32)],
    open: Open<'_>,
    rate: u32,
    (from_ms, to_ms): (u64, u64),
    give: &mut dyn FnMut(&[f32]) -> Result<()>,
) -> Result<()> {
    let place = |ms: u64| ms.saturating_mul(u64::from(rate)) / 1000;
    let (from, to) = (place(from_ms), place(to_ms));
    let mut seconds = 0f64;
    let mut start = 0u64;
    for (i, (samples, own)) in lengths.iter().enumerate() {
        seconds += *samples as f64 / f64::from((*own).max(1));
        // From the exact sum, so many short pieces do not add up an error.
        let end = (seconds * f64::from(rate)).round() as u64;
        let (a, b) = (from.max(start), to.min(end));
        if a < b {
            let mut sound = open(i)?;
            piece(sound.as_mut(), rate, a - start, b - a, give)?;
        }
        start = end;
    }
    Ok(())
}

/// [`range`] out of one sound that is open already, so that the next stretch
/// does not have to find its way again.
pub fn stretch(
    sound: &mut dyn Sound,
    (samples, own): (u64, u32),
    rate: u32,
    (from_ms, to_ms): (u64, u64),
    give: &mut dyn FnMut(&[f32]) -> Result<()>,
) -> Result<()> {
    let place = |ms: u64| ms.saturating_mul(u64::from(rate)) / 1000;
    let seconds = samples as f64 / f64::from(own.max(1));
    let end = (seconds * f64::from(rate)).round() as u64;
    let (from, to) = (place(from_ms), place(to_ms).min(end));
    if from >= to {
        return Ok(());
    }
    piece(sound, rate, from, to - from, give)
}

/// `count` samples at `rate` from the sample `from` on.
fn piece(
    sound: &mut dyn Sound,
    rate: u32,
    from: u64,
    count: u64,
    give: &mut dyn FnMut(&[f32]) -> Result<()>,
) -> Result<()> {
    let (up, down) = ratio(sound.rate(), rate);
    // Where the resampler's pattern begins anew, far enough ahead that its
    // filter has seen only real sound when the wanted samples come.
    let reach = 64 * down.div_ceil(up) + 64;
    let first = (from / up * down).saturating_sub(reach) / down * down;
    let mut skip = from - first / down * up;
    let at = sound.seek(first)?;
    let mut drop = first.saturating_sub(at);
    let mut resampler = Resampler::new(sound.rate(), rate);
    let mut left = count;
    let (mut x, mut out) = (Vec::with_capacity(PIECE), Vec::new());
    let mut more = true;
    while left > 0 {
        if more {
            x.clear();
            more = match sound.read(&mut x) {
                Ok(more) => more,
                Err(Error::Damaged) => false,
                Err(e) => return Err(e),
            };
            let gone = drop.min(x.len() as u64);
            drop -= gone;
            resampler.push(&x[gone as usize..], &mut out);
            if !more {
                resampler.finish(&mut out);
            }
        }
        let gone = skip.min(out.len() as u64);
        skip -= gone;
        out.drain(..gone as usize);
        if out.is_empty() && !more {
            // The sound is shorter than its length said, or it was damaged:
            // what follows must not move forward.
            out.resize(left.min(PIECE as u64) as usize, 0.0);
        }
        let n = left.min(out.len() as u64);
        give(&out[..n as usize])?;
        left -= n;
        out.drain(..n as usize);
    }
    Ok(())
}
