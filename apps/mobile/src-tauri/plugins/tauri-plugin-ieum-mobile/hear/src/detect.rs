//! Where somebody speaks, from what the speech detector found. The values are
//! those of `packages/speech/host/detect.mjs`: it errs on the side of hearing too
//! much, because what it leaves out is never written down.

use crate::pieces::Span;
use crate::sound::RATE;

pub const THRESHOLD: f64 = 0.15;
pub const MIN_SPEECH_MS: i32 = 100;
pub const MIN_SILENCE_MS: i32 = 300;
pub const PAD_MS: i32 = 500;
/// Silence shorter than this stays in: the engine takes it for the pause it is.
const SILENCE: usize = 5 * RATE;

/// Joins what has only a short silence between it.
pub fn spans(found: impl IntoIterator<Item = (i64, i64)>, samples: usize) -> Vec<Span> {
    let place = |at: i64| usize::try_from(at).unwrap_or(0).min(samples);
    let mut spans: Vec<Span> = Vec::new();
    for (from, to) in found {
        let (from, to) = (place(from), place(to));
        match spans.last_mut() {
            Some(last) if from < last.1 + SILENCE => last.1 = last.1.max(to),
            _ if from < to => spans.push((from, to)),
            _ => {}
        }
    }
    spans
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_long_silence_parts_two_stretches() {
        let s = RATE as i64;
        let found = [(0, s), (3 * s, 4 * s), (10 * s, 99 * s)];
        assert_eq!(
            spans(found, 12 * RATE),
            [(0, 4 * RATE), (10 * RATE, 12 * RATE)]
        );
        assert_eq!(spans([], 5), []);
    }
}
