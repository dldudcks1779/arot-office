//! Whether someone has been talking lately. It only decides when to ask about
//! a forgotten recording, so it leans towards hearing speech: a voice that is
//! missed brings a needless question, nothing more.
//!
//! Speech is voiced sound (it repeats 70 to 400 times a second) that stands out
//! from the steady noise of the room and comes and goes.

use crate::RATE;

/// Decoded to 8 kHz, 32 ms at a time.
const STEP: usize = 6;
const FRAME: usize = 256;
const LOW: usize = 8_000 / 400;
const HIGH: usize = 8_000 / 70;
/// Frames looked at together: three seconds.
const WINDOW: u32 = 94;
/// Voiced frames among them that make speech: a quarter of a second.
const VOICED: u32 = 8;
/// Loudness (mean square) below which nothing counts: about -57 dB.
const QUIET: f32 = 2e-6;

pub struct SpeechDetector {
    sum: f32,
    count: usize,
    frame: Vec<f32>,
    /// The room's own noise. It falls at once and rises slowly, so a hum that
    /// stays becomes part of it.
    floor: f32,
    /// One bit per frame, the newest lowest.
    voiced: u128,
}

impl Default for SpeechDetector {
    fn default() -> Self {
        Self {
            sum: 0.0,
            count: 0,
            frame: Vec::with_capacity(FRAME),
            floor: QUIET,
            voiced: 0,
        }
    }
}

impl SpeechDetector {
    /// Takes samples of [`RATE`]; `true` when they complete a stretch of speech.
    pub fn push(&mut self, x: &[f32]) -> bool {
        const { assert!(RATE as usize / STEP == 8_000) }
        let mut heard = false;
        for v in x {
            self.sum += v;
            self.count += 1;
            if self.count == STEP {
                self.frame.push(self.sum / STEP as f32);
                (self.sum, self.count) = (0.0, 0);
                if self.frame.len() == FRAME {
                    heard |= self.frame_done();
                    self.frame.clear();
                }
            }
        }
        heard
    }

    fn frame_done(&mut self) -> bool {
        let mean = self.frame.iter().sum::<f32>() / FRAME as f32;
        self.frame.iter_mut().for_each(|v| *v -= mean);
        let power = self.frame.iter().map(|v| v * v).sum::<f32>() / FRAME as f32;
        let loud = power > (self.floor * 4.0).max(QUIET);
        // Doubles in about four seconds of steady noise.
        self.floor = power.min(self.floor * 1.0055).max(1e-9);
        self.voiced = self.voiced << 1 | u128::from(loud && self.repeats());
        (self.voiced & ((1 << WINDOW) - 1)).count_ones() >= VOICED
    }

    /// Whether the frame looks like itself one voice period later.
    fn repeats(&self) -> bool {
        (LOW..=HIGH).any(|lag| {
            let (a, b) = (&self.frame[lag..], &self.frame[..FRAME - lag]);
            let (mut both, mut left, mut right) = (0f32, 1e-12f32, 1e-12f32);
            for (x, y) in a.iter().zip(b) {
                both += x * y;
                left += x * x;
                right += y * y;
            }
            both > 0.6 * (left * right).sqrt()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    fn noise(n: usize, loud: f32) -> Vec<f32> {
        let mut s = 1u32;
        (0..n)
            .map(|_| {
                s ^= s << 13;
                s ^= s >> 17;
                s ^= s << 5;
                (s as f32 / u32::MAX as f32 - 0.5) * 2.0 * loud
            })
            .collect()
    }

    /// Four syllables a second with a moving pitch.
    fn voice(n: usize, loud: f32) -> Vec<f32> {
        let mut phase = 0f32;
        (0..n)
            .map(|i| {
                let t = i as f32 / RATE as f32;
                phase = (phase + (130.0 + 30.0 * (t * 3.0).sin()) / RATE as f32).fract();
                let syllable = (t * 4.0 * TAU).sin().max(0.0);
                let tone: f32 = (1..12)
                    .map(|k| (phase * TAU * k as f32).sin() / k as f32)
                    .sum();
                tone * syllable * loud
            })
            .collect()
    }

    fn heard(d: &mut SpeechDetector, x: &[f32]) -> bool {
        x.chunks(480).map(|c| d.push(c)).filter(|h| *h).count() > 0
    }

    #[test]
    fn hears_a_voice_also_a_quiet_one_in_a_noisy_room() {
        let second = RATE as usize;
        assert!(heard(
            &mut SpeechDetector::default(),
            &voice(3 * second, 0.3)
        ));
        let mut d = SpeechDetector::default();
        assert!(!heard(&mut d, &noise(60 * second, 0.005)));
        let mixed: Vec<f32> = voice(5 * second, 0.02)
            .iter()
            .zip(noise(5 * second, 0.005))
            .map(|(a, b)| a + b)
            .collect();
        assert!(heard(&mut d, &mixed));
    }

    #[test]
    fn rooms_and_machines_are_not_speech() {
        let second = RATE as usize;
        let hum: Vec<f32> = (0..120 * second)
            .map(|i| 0.05 * (TAU * 120.0 * i as f32 / RATE as f32 % TAU).sin())
            .collect();
        let mut d = SpeechDetector::default();
        assert!(!heard(&mut d, &vec![0.0; 10 * second]));
        assert!(!heard(&mut d, &noise(60 * second, 0.2)));
        let mut d = SpeechDetector::default();
        heard(&mut d, &hum[..60 * second]);
        assert!(!heard(&mut d, &hum[60 * second..]));
    }
}
