//! Frames that go into Android's decoder together, and whether all of them came
//! out again. Kept apart from the calls to the system, so that it can be tested.

use std::collections::VecDeque;

use crate::formats::aac::{Config, Failed};

/// Samples of all channels that may come out of one buffer. The decoder has room
/// for 65,536, and drops without a word what is more.
const MOST_OUT: u32 = 60_000;

pub struct Batches {
    config: Config,
    /// Hz of the lower half, of which a frame holds 1024 samples.
    rate: u32,
    /// How many frames go together, and in how many bytes.
    most: u32,
    room: usize,
    next: Vec<u8>,
    frames: u32,
    /// The time of each one that is inside, and its frames.
    inside: VecDeque<(i64, u32)>,
}

impl Batches {
    /// `None` for a kind of AAC that has no bare form.
    pub fn new(config: &Config, room: usize) -> Option<Self> {
        let (rate, channels) = config.bare_form()?;
        Some(Self {
            config: config.clone(),
            rate,
            // The upper half doubles what comes out, and one channel can become two.
            most: (MOST_OUT / (2048 * channels.max(2))).max(1),
            room,
            next: Vec::new(),
            frames: 0,
            inside: VecDeque::new(),
        })
    }

    /// Adds a frame. `false`: there is no room left, and the others go first.
    pub fn add(&mut self, frame: &[u8]) -> Result<bool, Failed> {
        let head = self.config.bare_head(frame.len()).ok_or(Failed::Frame)?;
        let size = head.len() + frame.len();
        if self.frames == self.most || self.next.len() + size > self.room {
            return if self.frames == 0 {
                Err(Failed::Frame)
            } else {
                Ok(false)
            };
        }
        self.next.extend(head);
        self.next.extend(frame);
        self.frames += 1;
        Ok(true)
    }

    /// What goes in now, with how many frames, and is known by `time` from then on.
    pub fn take(&mut self, time: i64) -> Option<(Vec<u8>, u32)> {
        if self.frames == 0 {
            return None;
        }
        let frames = std::mem::take(&mut self.frames);
        self.inside.push_back((time, frames));
        Some((std::mem::take(&mut self.next), frames))
    }

    /// Whether all frames of the batch of `time` came out as `samples` at `rate`.
    /// Otherwise the last one in there is the silence that stands for the damaged
    /// one, and is taken away: whoever counts what came out finds that frame by it.
    pub fn count(&mut self, time: i64, rate: u32, samples: &mut Vec<f32>) -> bool {
        let per_frame = 1024 * rate as usize / self.rate.max(1) as usize;
        let batch = self.inside.pop_front();
        let Some((_, frames)) = batch.filter(|(mine, _)| *mine == time) else {
            // Nothing came out of the one before.
            samples.clear();
            return false;
        };
        if samples.len() == frames as usize * per_frame {
            return true;
        }
        let good = (samples.len() / per_frame.max(1)).saturating_sub(1);
        samples.truncate(good * per_frame);
        false
    }

    /// Whether there is nothing left to come at the end of the stream.
    pub fn is_empty(&self) -> bool {
        self.inside.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn batches(settings: &[u8]) -> Option<Batches> {
        let config = Config {
            settings: settings.to_vec(),
            rate: 48_000,
            channels: 2,
            alone: false,
        };
        Batches::new(&config, 8_192)
    }

    /// Plain AAC at 48 kHz in two channels, and the kind with an upper half.
    const PLAIN: [u8; 2] = [0x11, 0x90];
    const HIGH: [u8; 4] = [0x2b, 0x09, 0x88, 0x00];

    fn filled(b: &mut Batches, frames: usize, time: i64) -> usize {
        for _ in 0..frames {
            assert_eq!(b.add(&[7; 100]), Ok(true));
        }
        b.take(time).map_or(0, |(bytes, _)| bytes.len())
    }

    #[test]
    fn so_many_go_together_that_nothing_is_dropped() -> Result<(), Failed> {
        for (settings, channels) in [(&PLAIN[..], 2), (&HIGH[..], 2), (&[0x11, 0xb0], 6)] {
            let mut b = batches(settings).ok_or(Failed::Frame)?;
            let mut frames = 0;
            while b.add(&[1; 10])? {
                frames += 1;
            }
            assert!(frames * 2048 * channels < 65_536, "{frames} of {channels}");
            assert!((frames + 1) * 2048 * channels > MOST_OUT as usize);
        }
        // Large ones fill the buffer before that.
        let mut b = batches(&PLAIN).ok_or(Failed::Frame)?;
        assert!(b.add(&[1; 4_000])? && b.add(&[1; 4_000])? && !b.add(&[1; 4_000])?);
        assert_eq!(
            b.take(0).map(|(bytes, n)| (bytes.len(), n)),
            Some((8_014, 2))
        );
        // One that never fits is not waited for.
        assert_eq!(b.add(&[1; 8_190]), Err(Failed::Frame));
        assert!(b.take(1).is_none());
        Ok(())
    }

    #[test]
    fn a_damaged_frame_is_found_by_what_is_missing() -> Result<(), Failed> {
        let mut b = batches(&PLAIN).ok_or(Failed::Frame)?;
        assert_eq!(filled(&mut b, 14, 0), 14 * 107);
        filled(&mut b, 14, 5);
        filled(&mut b, 14, 9);
        let mut x = vec![0.5; 14 * 1024];
        assert!(b.count(0, 48_000, &mut x));
        assert_eq!(x.len(), 14 * 1024);
        // The sixth frame was damaged: five came out, then its silence, and no more.
        let mut x = vec![0.5; 6 * 1024];
        assert!(!b.count(5, 48_000, &mut x));
        assert_eq!(x.len(), 5 * 1024);
        assert!(!b.is_empty());
        Ok(())
    }

    #[test]
    fn a_batch_without_an_answer_is_not_taken_for_the_next_one() -> Result<(), Failed> {
        let mut b = batches(&PLAIN).ok_or(Failed::Frame)?;
        filled(&mut b, 3, 0);
        filled(&mut b, 3, 5);
        let mut x = vec![0.5; 3 * 1024];
        assert!(!b.count(5, 48_000, &mut x));
        assert!(x.is_empty());
        // One that nobody asked for.
        let mut b = batches(&PLAIN).ok_or(Failed::Frame)?;
        let mut x = vec![0.5; 1024];
        assert!(!b.count(0, 48_000, &mut x) && x.is_empty());
        Ok(())
    }

    #[test]
    fn the_upper_half_doubles_what_a_frame_gives() -> Result<(), Failed> {
        let mut b = batches(&HIGH).ok_or(Failed::Frame)?;
        filled(&mut b, 4, 0);
        filled(&mut b, 4, 1);
        assert!(b.count(0, 48_000, &mut vec![0.5; 4 * 2048]));
        // Until it finds that half, a decoder gives the lower one.
        assert!(b.count(1, 24_000, &mut vec![0.5; 4 * 1024]));
        assert!(b.is_empty());
        assert!(batches(&[]).is_none());
        Ok(())
    }
}
