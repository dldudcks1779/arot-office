//! Changes the sample rate of a sound that arrives in pieces. The position is
//! kept in whole numbers, so nothing drifts however long it runs.

use std::f64::consts::PI;

/// Samples on each side of a point that take part, at the lower of the rates.
const REACH: f64 = 24.0;
/// How much of the band below the lower rate's limit is kept.
const BAND: f64 = 0.94;

pub struct Resampler {
    /// `up` samples come out for every `down` that go in.
    up: usize,
    down: usize,
    taps: usize,
    /// One filter per position between two samples, `up` of them.
    filters: Vec<f32>,
    past: Vec<f32>,
    at: usize,
    phase: usize,
    taken: u64,
    given: u64,
}

fn gcd(a: usize, b: usize) -> usize {
    if b == 0 { a } else { gcd(b, a % b) }
}

impl Resampler {
    /// Rates are in Hz and not zero.
    #[must_use]
    pub fn new(from: u32, to: u32) -> Self {
        let (from, to) = (from.max(1) as usize, to.max(1) as usize);
        let g = gcd(from, to);
        let (up, down) = (to / g, from / g);
        if up == down {
            return Self {
                up,
                down,
                taps: 0,
                filters: Vec::new(),
                past: Vec::new(),
                at: 0,
                phase: 0,
                taken: 0,
                given: 0,
            };
        }
        let cut = (to as f64 / from as f64).min(1.0) * BAND;
        let half = (REACH / cut).ceil() as usize;
        let taps = half * 2;
        let mut filters = Vec::with_capacity(up * taps);
        for p in 0..up {
            let row: Vec<f64> = (0..taps)
                .map(|t| {
                    let x = t as f64 - (half as f64 - 1.0) - p as f64 / up as f64;
                    let sinc = if x.abs() < 1e-9 {
                        cut
                    } else {
                        (PI * x * cut).sin() / (PI * x)
                    };
                    let r = PI * (x / half as f64).clamp(-1.0, 1.0);
                    sinc * (0.42 + 0.5 * r.cos() + 0.08 * (2.0 * r).cos())
                })
                .collect();
            let sum: f64 = row.iter().sum();
            filters.extend(row.iter().map(|c| (c / sum) as f32));
        }
        Self {
            up,
            down,
            taps,
            filters,
            past: vec![0.0; half - 1],
            at: 0,
            phase: 0,
            taken: 0,
            given: 0,
        }
    }

    /// How many samples will have come out for what went in, once finished.
    #[must_use]
    pub fn total(&self) -> u64 {
        scaled(self.taken, self.up as u64, self.down as u64)
    }

    pub fn push(&mut self, x: &[f32], out: &mut Vec<f32>) {
        self.taken += x.len() as u64;
        if self.up == self.down {
            out.extend_from_slice(x);
            return;
        }
        self.past.extend_from_slice(x);
        self.run(u64::MAX, out);
    }

    /// Gives out the rest. Nothing may be pushed afterwards.
    pub fn finish(&mut self, out: &mut Vec<f32>) {
        if self.up == self.down {
            return;
        }
        self.past.resize(self.past.len() + self.taps, 0.0);
        self.run(self.total(), out);
    }

    fn run(&mut self, until: u64, out: &mut Vec<f32>) {
        while self.at + self.taps <= self.past.len() && self.given < until {
            let x = &self.past[self.at..self.at + self.taps];
            let c = &self.filters[self.phase * self.taps..(self.phase + 1) * self.taps];
            // Eight sums side by side, which the compiler turns into vector code.
            let mut sums = [0f32; 8];
            let (xs, x_rest) = x.as_chunks::<8>();
            let (cs, c_rest) = c.as_chunks::<8>();
            let rest: f32 = x_rest.iter().zip(c_rest).map(|(a, b)| a * b).sum();
            for (a, b) in xs.iter().zip(cs) {
                for i in 0..8 {
                    sums[i] += a[i] * b[i];
                }
            }
            out.push(sums.iter().sum::<f32>() + rest);
            self.given += 1;
            self.phase += self.down;
            self.at += self.phase / self.up;
            self.phase %= self.up;
        }
        if self.at > 1 << 14 {
            let gone = self.at.min(self.past.len());
            self.past.drain(..gone);
            self.at -= gone;
        }
    }
}

/// `n * up / down`, rounded up.
#[must_use]
pub fn scaled(n: u64, up: u64, down: u64) -> u64 {
    let wide = (u128::from(n) * u128::from(up)).div_ceil(u128::from(down.max(1)));
    u64::try_from(wide).unwrap_or(u64::MAX)
}

/// The smallest whole numbers with `out = in * up / down`.
#[must_use]
pub fn ratio(from: u32, to: u32) -> (u64, u64) {
    let g = gcd(from.max(1) as usize, to.max(1) as usize) as u64;
    (u64::from(to.max(1)) / g, u64::from(from.max(1)) / g)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(rate: u32, hz: f64, n: usize, from: usize) -> Vec<f32> {
        (from..from + n)
            .map(|i| (0.5 * (2.0 * PI * hz * i as f64 / f64::from(rate)).sin()) as f32)
            .collect()
    }

    #[test]
    fn pieces_of_any_size_give_the_same_sound() {
        let x = sine(44_100, 440.0, 44_100, 0);
        let mut whole = Vec::new();
        let mut r = Resampler::new(44_100, 48_000);
        r.push(&x, &mut whole);
        r.finish(&mut whole);
        assert_eq!(whole.len(), 48_000);
        let mut pieces = Vec::new();
        let mut r = Resampler::new(44_100, 48_000);
        for (i, c) in x.chunks(97).enumerate() {
            r.push(&c[..i % 97 % c.len().max(1)], &mut pieces);
            r.push(&c[i % 97 % c.len().max(1)..], &mut pieces);
        }
        r.finish(&mut pieces);
        assert_eq!(whole, pieces);
    }

    #[test]
    fn an_hour_does_not_drift() {
        // The phase of a tone still fits at the end of the hour.
        for rate in [11_025u32, 44_100, 96_000] {
            let mut r = Resampler::new(rate, 48_000);
            let mut out = Vec::new();
            let mut given = 0u64;
            let second = rate as usize;
            let mut worst = 0f32;
            // Whole cycles per second, so every second is the same.
            let x = sine(rate, 1000.0, second, 0);
            for s in 0..3600usize {
                r.push(&x, &mut out);
                if s == 3599 {
                    for (i, y) in out[..4800].iter().enumerate() {
                        let at = given + i as u64;
                        let want =
                            0.5 * (2.0 * PI * 1000.0 * (at % 48_000) as f64 / 48_000.0).sin();
                        worst = worst.max((y - want as f32).abs());
                    }
                }
                given += out.len() as u64;
                out.clear();
            }
            r.finish(&mut out);
            assert_eq!(given + out.len() as u64, 3600 * 48_000, "{rate}");
            assert!(worst < 1e-3, "{rate}: {worst}");
        }
    }

    #[test]
    fn what_the_lower_rate_cannot_hold_is_gone() {
        let mut out = Vec::new();
        let mut r = Resampler::new(48_000, 16_000);
        r.push(&sine(48_000, 9_000.0, 48_000, 0), &mut out);
        let loudest = out[1000..15_000].iter().fold(0f32, |m, v| m.max(v.abs()));
        assert!(loudest < 1e-3, "{loudest}");
    }
}
