//! Evens out loudness before the voices are told apart, so that somebody far from
//! the microphone is not taken for the room. Only the diarizer and the speech
//! detector hear it. The same as `packages/speech/host/level.mjs`, where the
//! values and what they were measured on are explained.

use std::collections::VecDeque;
use std::sync::LazyLock;

/// Samples judged together: 150 ms.
const FRAME: usize = 2400;
/// Frames looked at on each side.
const LOOK: usize = 2;
/// Where the loudest sample of a frame is brought to.
const PEAK: f64 = 0.6;
/// The highest gain.
const MOST: f64 = 30.0;

static WEIGHTS: LazyLock<[f64; 2 * LOOK + 1]> = LazyLock::new(|| {
    let spread = LOOK as f64 / 3.0;
    let bell: [f64; 2 * LOOK + 1] = std::array::from_fn(|i| {
        (-(i as f64 - LOOK as f64).powi(2) / (2.0 * spread * spread)).exp()
    });
    let sum: f64 = bell.iter().sum();
    bell.map(|x| x / sum)
});

#[derive(Default)]
pub struct Leveller {
    /// Frames not given out yet.
    frames: VecDeque<Vec<f32>>,
    /// What each frame alone would ask for; the first belongs to frame `first_ask`.
    asks: VecDeque<f64>,
    first_ask: usize,
    /// The smallest ask around each frame.
    least: VecDeque<f64>,
    first_least: usize,
    given: usize,
    before: f64,
    rest: Vec<f32>,
}

impl Leveller {
    /// Takes more sound and gives what can already be levelled.
    pub fn push(&mut self, pcm: &[f32]) -> Vec<f32> {
        self.rest.extend_from_slice(pcm);
        let all = std::mem::take(&mut self.rest);
        let (frames, rest) = all.as_chunks::<FRAME>();
        for frame in frames {
            self.take(frame.to_vec());
        }
        self.rest = rest.to_vec();
        self.give(false)
    }

    /// The rest of the sound.
    pub fn end(&mut self) -> Vec<f32> {
        let rest = std::mem::take(&mut self.rest);
        if !rest.is_empty() {
            self.take(rest);
        }
        self.give(true)
    }

    fn take(&mut self, frame: Vec<f32>) {
        let peak = frame.iter().fold(0f32, |a, x| a.max(x.abs()));
        self.frames.push_back(frame);
        self.asks
            .push_back(MOST.min(PEAK / f64::from(peak).max(1e-6)));
    }

    fn give(&mut self, ended: bool) -> Vec<f32> {
        let asked = self.first_ask + self.asks.len();
        for i in self.first_least + self.least.len()..asked {
            if !ended && i + LOOK >= asked {
                break;
            }
            let from = i.saturating_sub(LOOK).max(self.first_ask) - self.first_ask;
            let to = (i + LOOK + 1).min(asked) - self.first_ask;
            let least = self
                .asks
                .range(from..to)
                .fold(f64::INFINITY, |a, b| a.min(*b));
            self.least.push_back(least);
        }
        let known = self.first_least + self.least.len();
        let mut out = Vec::with_capacity(self.frames.iter().map(Vec::len).sum());
        while ended || self.given + LOOK < known {
            let Some(frame) = self.frames.pop_front() else {
                break;
            };
            let gain: f64 = WEIGHTS
                .iter()
                .enumerate()
                .map(|(k, weight)| {
                    let at = (self.given + k).saturating_sub(LOOK).min(known - 1);
                    weight * self.least[at - self.first_least]
                })
                .sum();
            let before = if self.given == 0 { gain } else { self.before };
            let count = frame.len() as f64;
            out.extend(frame.iter().enumerate().map(|(i, x)| {
                let now = before + ((gain - before) * (i + 1) as f64) / count;
                (f64::from(*x) * now).clamp(-1.0, 1.0) as f32
            }));
            self.before = gain;
            self.given += 1;
            // Frame 0 stands in for what lies before the beginning.
            while self.first_least + LOOK < self.given {
                self.least.pop_front();
                self.first_least += 1;
            }
            while self.first_ask + LOOK < self.first_least + self.least.len() {
                self.asks.pop_front();
                self.first_ask += 1;
            }
        }
        out
    }
}

/// A whole sound at once.
pub fn level(pcm: &[f32]) -> Vec<f32> {
    let mut leveller = Leveller::default();
    let mut out = leveller.push(pcm);
    out.extend(leveller.end());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn loud(seconds: usize, peak: f64) -> impl Iterator<Item = f32> {
        (0..seconds * 16_000).map(move |i| ((i as f64 / 3.0).sin() * peak) as f32)
    }

    fn peak(pcm: &[f32], from: usize, to: usize) -> f32 {
        pcm[from * 16_000..to * 16_000]
            .iter()
            .fold(0f32, |a, x| a.max(x.abs()))
    }

    #[test]
    fn brings_somebody_far_away_nearer_and_keeps_every_sample() {
        let mut pcm: Vec<f32> = loud(5, 0.5).chain(loud(5, 0.02)).collect();
        pcm.extend([0.0; 123]);
        let out = level(&pcm);
        assert_eq!(out.len(), pcm.len());
        assert!((peak(&out, 1, 4) - 0.6).abs() < 0.05);
        assert!((peak(&out, 7, 9) - 0.6).abs() < 0.05);
        assert!(level(&[0.0; 50_000]).iter().all(|x| *x == 0.0));
    }

    #[test]
    fn gives_the_same_in_pieces_of_any_size_and_holds_only_moments() {
        let pcm: Vec<f32> = (0..100_000)
            .map(|i| ((f64::from(i) / 7.0).sin() * f64::from(i % 9000) / 9000.0) as f32)
            .collect();
        let whole = level(&pcm);
        for size in [999, 16_000, 70_000] {
            let mut leveller = Leveller::default();
            let mut out = Vec::new();
            for part in pcm.chunks(size) {
                out.extend(leveller.push(part));
                assert!(leveller.frames.len() <= 5);
            }
            out.extend(leveller.end());
            assert_eq!(out, whole);
        }
    }
}
