//! From the microphone's callback to the loop, without waiting, locking or
//! asking for memory on the way in.

use ieum_voice_core::clock::Now;
use rtrb::{Consumer, Producer, RingBuffer};

/// How long the loop may be held up before sound is lost.
const SECONDS: usize = 10;
/// Callbacks come at most about a thousand times a second.
const PIECES: usize = SECONDS * 1_000;

/// One callback's worth of sound.
#[derive(Debug, Clone, Copy)]
pub struct Piece {
    values: usize,
    pub rate: u32,
    pub channels: u16,
    /// When its last sample was captured.
    pub at: Now,
}

/// The callback's end.
pub struct Intake {
    pieces: Producer<Piece>,
    values: Producer<f32>,
    rate: u32,
    channels: u16,
}

/// The loop's end.
pub struct Sound {
    pieces: Consumer<Piece>,
    values: Consumer<f32>,
}

pub fn ring(rate: u32, channels: u16) -> (Intake, Sound) {
    let size = rate as usize * usize::from(channels.max(1)) * SECONDS;
    let (values_in, values_out) = RingBuffer::new(size);
    let (pieces_in, pieces_out) = RingBuffer::new(PIECES);
    (
        Intake {
            pieces: pieces_in,
            values: values_in,
            rate,
            channels,
        },
        Sound {
            pieces: pieces_out,
            values: values_out,
        },
    )
}

impl Intake {
    /// Takes all of it or, when the loop has stood still for too long, nothing:
    /// the recorder sees from the times that something is missing.
    pub fn put(&mut self, values: impl ExactSizeIterator<Item = f32>, at: Now) {
        let n = values.len();
        if n == 0 || self.pieces.is_full() {
            return;
        }
        let Ok(chunk) = self.values.write_chunk_uninit(n) else {
            return;
        };
        chunk.fill_from_iter(values);
        let piece = Piece {
            values: n,
            rate: self.rate,
            channels: self.channels,
            at,
        };
        // There is room: only this end fills it.
        let _ = self.pieces.push(piece);
    }
}

impl Sound {
    /// How many pieces are there now.
    pub fn waiting(&self) -> usize {
        self.pieces.slots()
    }

    /// The next piece, its samples in `into`.
    pub fn take(&mut self, into: &mut Vec<f32>) -> Option<Piece> {
        let piece = self.pieces.pop().ok()?;
        into.clear();
        // The samples went in before the piece that counts them.
        let chunk = self.values.read_chunk(piece.values).ok()?;
        let (a, b) = chunk.as_slices();
        into.extend_from_slice(a);
        into.extend_from_slice(b);
        chunk.commit_all();
        Some(piece)
    }

    /// The stream is closed and everything it brought is taken.
    pub fn is_over(&self) -> bool {
        self.pieces.is_abandoned() && self.pieces.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(t: i64) -> Now {
        Now {
            boot_ms: t,
            wall_ms: t,
        }
    }

    #[test]
    fn gives_back_every_piece_in_order() {
        let (mut intake, mut sound) = ring(1_000, 2);
        let mut got = vec![];
        let mut next = 0;
        for round in 0..500 {
            for n in [7, 160, 2] {
                intake.put((next..next + n).map(|v| v as f32), at(round));
                next += n;
            }
            while let Some(piece) = sound.take(&mut got) {
                assert_eq!((piece.channels, piece.at), (2, at(round)));
                assert!(got.windows(2).all(|w| w[1] == w[0] + 1.0));
            }
            assert_eq!(*got.last().unwrap(), (next - 1) as f32);
        }
    }

    #[test]
    fn a_loop_that_stands_still_loses_whole_pieces_only() {
        let (mut intake, mut sound) = ring(1_000, 1);
        // Twelve seconds, and there is room for ten.
        for i in 0..120 {
            intake.put((0..100).map(|_| i as f32), at(i));
        }
        assert_eq!(sound.waiting(), 100);
        let mut got = vec![];
        for i in 0..100 {
            assert_eq!(sound.take(&mut got).unwrap().at, at(i));
            assert_eq!(got, [i as f32; 100]);
        }
        assert!(sound.take(&mut got).is_none());
        assert!(!sound.is_over());
        intake.put([1.0].into_iter(), at(500));
        drop(intake);
        assert!(!sound.is_over());
        assert_eq!(sound.take(&mut got).unwrap().at, at(500));
        assert!(sound.is_over());
    }
}
