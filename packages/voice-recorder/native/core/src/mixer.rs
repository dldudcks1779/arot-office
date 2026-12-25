//! Many microphone channels to one. A microphone array reports four channels,
//! and a headset may fill only one of two, so silent channels do not count.

pub struct Mixer {
    live: Vec<bool>,
    gain: f32,
}

/// Sound as a microphone gives it: channels one after another, frame by frame.
#[derive(Debug, Clone, Copy)]
pub enum Pcm<'a> {
    F32(&'a [f32]),
    I16(&'a [i16]),
}

impl<'a> Pcm<'a> {
    /// Without its first `n` values.
    pub(crate) fn after(self, n: usize) -> Pcm<'a> {
        match self {
            Pcm::F32(x) => Pcm::F32(x.get(n..).unwrap_or(&[])),
            Pcm::I16(x) => Pcm::I16(x.get(n..).unwrap_or(&[])),
        }
    }

    #[must_use]
    pub fn len(&self) -> usize {
        match self {
            Pcm::F32(x) => x.len(),
            Pcm::I16(x) => x.len(),
        }
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Nothing but zeros, as a microphone that is cut off gives.
    #[must_use]
    pub fn is_silent(&self) -> bool {
        match self {
            Pcm::F32(x) => x.iter().all(|v| *v == 0.0 || !v.is_finite()),
            Pcm::I16(x) => x.iter().all(|v| *v == 0),
        }
    }
}

impl Mixer {
    pub fn new(channels: usize) -> Self {
        Self {
            live: vec![false; channels.max(1)],
            gain: 0.0,
        }
    }

    pub fn push(&mut self, pcm: Pcm<'_>, out: &mut Vec<f32>) {
        match pcm {
            // A driver's NaN must not reach the encoder.
            Pcm::F32(x) => self.mix(
                x,
                |v| {
                    if v.is_finite() {
                        v.clamp(-1.0, 1.0)
                    } else {
                        0.0
                    }
                },
                out,
            ),
            Pcm::I16(x) => self.mix(x, |v| f32::from(v) / 32_768.0, out),
        }
    }

    fn mix<T: Copy>(&mut self, x: &[T], value: impl Fn(T) -> f32, out: &mut Vec<f32>) {
        let channels = self.live.len();
        if channels == 1 {
            out.extend(x.iter().map(|v| value(*v)));
            return;
        }
        let before = self.live.iter().filter(|l| **l).count();
        for frame in x.chunks_exact(channels) {
            for (live, v) in self.live.iter_mut().zip(frame) {
                *live |= value(*v) != 0.0;
            }
        }
        let count = self.live.iter().filter(|l| **l).count();
        let goal = 1.0 / count.max(1) as f32;
        if before == 0 {
            self.gain = goal;
        }
        for frame in x.chunks_exact(channels) {
            // Another channel waking up changes the share of each without a click.
            self.gain += (goal - self.gain) * 0.005;
            out.push(frame.iter().map(|v| value(*v)).sum::<f32>() * self.gain);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silent_channels_do_not_make_it_quiet() {
        let mut out = Vec::new();
        Mixer::new(4).push(Pcm::F32(&[0.5, 0.0, 0.0, 0.0].repeat(100)), &mut out);
        assert_eq!(out, vec![0.5; 100]);
        out.clear();
        Mixer::new(2).push(Pcm::I16(&[16_384, 8_192].repeat(100)), &mut out);
        assert!(out.iter().all(|v| (v - 0.375).abs() < 1e-6));
    }

    #[test]
    fn a_channel_waking_up_does_not_click() {
        let mut m = Mixer::new(2);
        let mut out = Vec::new();
        m.push(Pcm::F32(&[0.5, 0.0].repeat(480)), &mut out);
        m.push(Pcm::F32(&[0.5, 0.001].repeat(4800)), &mut out);
        let step = out.windows(2).fold(0f32, |s, w| s.max((w[1] - w[0]).abs()));
        assert!(step < 0.005, "{step}");
        assert!((out[out.len() - 1] - 0.25).abs() < 0.01);
    }

    #[test]
    fn broken_values_become_silence() {
        let mut out = Vec::new();
        Mixer::new(1).push(Pcm::F32(&[f32::NAN, f32::INFINITY, 7.0]), &mut out);
        assert_eq!(out, [0.0, 0.0, 1.0]);
    }
}
