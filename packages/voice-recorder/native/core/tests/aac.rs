//! AAC with a decoder that is made up, so that every place can be told: which
//! frames are found, and where what they become ends up.

#![allow(clippy::unwrap_used, clippy::panic)]

mod common;

use std::fs;
use std::io::Cursor;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use ieum_voice_core::Error;
use ieum_voice_core::convert::{Sink, convert};
use ieum_voice_core::formats::aac::{Aac, Config, Failed, FrameDecoder, Make, Piece};
use ieum_voice_core::formats::{Sound, Source, detect, is_locked};

const RATE: u32 = 48_000;
const PER: usize = 1024;

/// How the decoder behaves.
#[derive(Clone, Default)]
struct Manner {
    /// Frames that stay inside until the next ones come.
    late: usize,
    /// Comes out with twice the rate in the file, as one kind of AAC does, and
    /// with the plain rate for so many frames after each start.
    double: bool,
    plain_at_first: usize,
    /// Hangs at this frame.
    hangs: Option<u32>,
    /// Gives nothing at all.
    silent: bool,
    /// From this frame on it gives another rate.
    other_rate: Option<u32>,
}

struct Fake {
    manner: Manner,
    rate: u32,
    inside: Vec<u32>,
    given: usize,
}

/// The number of a frame in its first bytes. All ones: one that cannot be decoded.
fn number(frame: &[u8]) -> Option<u32> {
    let n = u32::from_be_bytes(frame.get(..4)?.try_into().unwrap());
    (n != u32::MAX).then_some(n)
}

/// What a sample says: the frame it is from, and its place there.
fn value(frame: u32, i: usize) -> f32 {
    frame as f32 + i as f32 / 4096.0
}

impl Fake {
    fn give(&mut self, n: u32, out: &mut Vec<Piece>) {
        let m = &self.manner;
        let plain = !m.double || self.given < m.plain_at_first;
        self.given += 1;
        if m.silent {
            return;
        }
        let (rate, per) = if plain {
            (self.rate, PER)
        } else {
            (2 * self.rate, 2 * PER)
        };
        let rate = if m.other_rate.is_some_and(|from| n >= from) {
            32_000
        } else {
            rate
        };
        let step = if plain { 1 } else { 2 };
        let samples = (0..per).map(|i| value(n, i / step)).collect();
        out.push(Piece { rate, samples });
    }
}

impl FrameDecoder for Fake {
    fn put(&mut self, frame: &[u8], out: &mut Vec<Piece>) -> Result<(), Failed> {
        let n = number(frame).ok_or(Failed::Frame)?;
        if self.manner.hangs == Some(n) {
            return Err(Failed::Stuck);
        }
        self.inside.push(n);
        if self.inside.len() > self.manner.late {
            let n = self.inside.remove(0);
            self.give(n, out);
        }
        Ok(())
    }

    fn end(&mut self, out: &mut Vec<Piece>) -> Result<(), Failed> {
        for n in std::mem::take(&mut self.inside) {
            self.give(n, out);
        }
        Ok(())
    }
}

fn make(manner: &Manner) -> Make {
    let manner = manner.clone();
    Arc::new(move |config: &Config| {
        Some(Box::new(Fake {
            manner: manner.clone(),
            rate: config.rate,
            inside: Vec::new(),
            given: 0,
        }) as Box<dyn FrameDecoder>)
    })
}

/// Bare frames with their numbers inside. `None` cannot be decoded.
fn adts(frames: impl IntoIterator<Item = Option<u32>>) -> Vec<u8> {
    let mut b = Vec::new();
    for (i, n) in frames.into_iter().enumerate() {
        let body = 20 + i % 7;
        let size = 7 + body;
        b.extend([0xff, 0xf1, 1 << 6 | 3 << 2, 1 << 6 | (size >> 11) as u8]);
        b.extend([(size >> 3) as u8, (size << 5) as u8 | 0x1f, 0xfc]);
        b.extend(n.unwrap_or(u32::MAX).to_be_bytes());
        b.extend(vec![7; body - 4]);
    }
    b
}

fn source(b: &[u8]) -> Box<dyn Source> {
    Box::new(Cursor::new(b.to_vec()))
}

fn opened(b: &[u8], manner: &Manner) -> Result<Aac, Error> {
    Aac::open(source(b), true, make(manner))
}

fn rest(sound: &mut dyn Sound) -> (Vec<f32>, bool) {
    let mut x = Vec::new();
    for _ in 0..100_000 {
        match sound.read(&mut x) {
            Ok(true) => {}
            Ok(false) => return (x, sound.is_damaged()),
            Err(Error::Damaged) => return (x, true),
            Err(e) => panic!("{e}"),
        }
    }
    panic!("it never ends");
}

fn bytes(name: &str) -> Vec<u8> {
    fs::read(common::fixtures().join(name)).unwrap()
}

/// Every sample from `at` on says that it is where it belongs, except in `lost` frames.
fn in_place(x: &[f32], at: usize, lost: &[usize]) {
    for (i, v) in x.iter().enumerate() {
        let place = at + i;
        let frame = place / PER;
        let want = if lost.contains(&frame) {
            0.0
        } else {
            value(frame as u32, place % PER)
        };
        assert_eq!(*v, want, "at {place}");
    }
}

#[test]
fn everything_comes_out_in_its_place() {
    let b = adts((0..100).map(Some));
    for late in [0, 1, 3, 40] {
        let manner = Manner {
            late,
            ..Manner::default()
        };
        let mut sound = opened(&b, &manner).unwrap();
        assert_eq!(
            (sound.rate(), sound.length()),
            (RATE, Some(100 * PER as u64))
        );
        let (x, damaged) = rest(&mut sound);
        assert_eq!((x.len(), damaged), (100 * PER, false));
        in_place(&x, 0, &[]);
        for to in [
            0, 1, 1_023, 1_024, 40_000, 60_123, 102_399, 102_400, 9_999_999,
        ] {
            let at = sound.seek(to).unwrap() as usize;
            assert!(at as u64 <= to && to.min(102_400) - at as u64 <= 14 * PER as u64);
            let (x, damaged) = rest(&mut sound);
            assert_eq!((at + x.len(), damaged), (100 * PER, false));
            in_place(&x, at, &[]);
        }
    }
}

#[test]
fn a_frame_that_cannot_be_decoded_is_silent_and_moves_nothing() {
    let lost = [0, 1, 30, 50, 51, 99];
    let frames = (0..100).map(|n| (!lost.contains(&(n as usize))).then_some(n));
    let b = adts(frames);
    for late in [0, 2, 10] {
        let manner = Manner {
            late,
            ..Manner::default()
        };
        let (x, damaged) = rest(&mut opened(&b, &manner).unwrap());
        assert_eq!((x.len(), damaged), (100 * PER, true), "{late}");
        // A decoder that breaks down takes with it what was still inside: the
        // frame that came out last tells where, so one good frame may go first.
        if late == 0 {
            in_place(&x, 0, &lost);
        }
        for frame in [10, 35, 70, 85] {
            assert_eq!(x[frame * PER + 5], value(frame as u32, 5), "{late}");
        }
    }
}

#[test]
fn bytes_between_frames_are_passed_over() {
    let mut b = adts((0..40).map(Some));
    let half = adts((0..20).map(Some)).len();
    b.splice(half..half, [0u8, 0xff, 0xf1, 9, 9, 9]);
    let (x, damaged) = rest(&mut opened(&b, &Manner::default()).unwrap());
    assert_eq!((x.len(), damaged), (40 * PER, true));
    in_place(&x, 0, &[]);
    // What other programs put at the end is not damage.
    let mut b = adts((0..40).map(Some));
    b.extend(b"TAG and a title");
    let (x, damaged) = rest(&mut opened(&b, &Manner::default()).unwrap());
    assert_eq!((x.len(), damaged), (40 * PER, false));
    // A file that breaks off gives what it has.
    let b = adts((0..40).map(Some));
    let (x, damaged) = rest(&mut opened(&b[..b.len() - 3], &Manner::default()).unwrap());
    assert_eq!((x.len(), damaged), (39 * PER, true));
}

#[test]
fn the_rate_is_the_one_that_comes_out() {
    let b = adts((0..60).map(Some));
    for plain_at_first in [0, 2, 5] {
        let manner = Manner {
            double: true,
            plain_at_first,
            late: 1,
            ..Manner::default()
        };
        let mut sound = opened(&b, &manner).unwrap();
        assert_eq!(sound.rate(), 2 * RATE);
        assert_eq!(sound.length(), Some(120 * PER as u64));
        for to in [0, 70_000] {
            let at = sound.seek(to).unwrap() as usize;
            let (x, damaged) = rest(&mut sound);
            assert_eq!((at + x.len(), damaged), (120 * PER, false));
            for (i, v) in x.iter().enumerate() {
                let place = (at + i) / 2;
                assert_eq!(*v, value((place / PER) as u32, place % PER));
            }
        }
    }
}

/// Gives the lower half of a sound, and with the settings of the other kind the
/// upper half as well. Whether there is one, it cannot tell.
struct Halves {
    announced: bool,
}

impl FrameDecoder for Halves {
    fn put(&mut self, _: &[u8], out: &mut Vec<Piece>) -> Result<(), Failed> {
        let (rate, per) = if self.announced {
            (48_000, 2_048)
        } else {
            (24_000, 1_024)
        };
        out.push(Piece {
            rate,
            samples: vec![0.1; per],
        });
        Ok(())
    }

    fn end(&mut self, _: &mut Vec<Piece>) -> Result<(), Failed> {
        Ok(())
    }
}

#[test]
fn an_upper_half_that_nobody_announced_is_found() {
    // Bare frames at 24 kHz, which cannot say that there is more. The first
    // file has more; the frames say so.
    for (name, upper) in [("high.aac", true), ("low.aac", false)] {
        let b = bytes(name);
        let seen = Arc::new(Mutex::new(Vec::new()));
        let settings = Arc::clone(&seen);
        let make: Make = Arc::new(move |config: &Config| {
            settings.lock().unwrap().push(config.settings.clone());
            let announced = config.settings[0] >> 3 == 5;
            Some(Box::new(Halves { announced }) as Box<dyn FrameDecoder>)
        });
        let sound = Aac::open(source(&b), true, make).unwrap();
        let frames = sound.length().unwrap() / if sound.rate() == 48_000 { 2_048 } else { 1_024 };
        // Android's own decoder finds it, so nothing is asked for there.
        let looks = upper && !cfg!(target_os = "android");
        let rate = if looks { 48_000 } else { 24_000 };
        assert_eq!(sound.rate(), rate, "{name}");
        assert!(frames > 70, "{name}");
        // As the encoder wrote them into the file that says so.
        let told = seen.lock().unwrap().iter().any(|s| s[0] >> 3 == 5);
        assert_eq!(told, looks, "{name}");
    }
}

#[test]
fn a_decoder_that_hangs_or_says_nothing_ends_the_sound() {
    let b = adts((0..900).map(Some));
    // One hang is passed over like a damaged frame.
    let (x, damaged) = rest(
        &mut opened(
            &b,
            &Manner {
                hangs: Some(500),
                ..Manner::default()
            },
        )
        .unwrap(),
    );
    assert_eq!((x.len(), damaged), (900 * PER, true));
    in_place(&x, 0, &[500]);
    let silent = Manner {
        silent: true,
        ..Manner::default()
    };
    assert!(matches!(opened(&b, &silent), Err(Error::Damaged)));
    let at_once = Manner {
        hangs: Some(3),
        ..Manner::default()
    };
    assert!(matches!(opened(&b, &at_once), Err(Error::Damaged)));
    // One that hangs again and again is not waited for again and again.
    let tries = Arc::new(AtomicUsize::new(0));
    let count = Arc::clone(&tries);
    let first = Mutex::new(Some(()));
    let make: Make = Arc::new(move |config: &Config| {
        let opening = first.lock().unwrap().take().is_some();
        let hangs = (!opening).then(|| 10 * count.fetch_add(1, Ordering::Relaxed) as u32 + 10);
        Some(Box::new(Fake {
            manner: Manner {
                hangs,
                ..Manner::default()
            },
            rate: config.rate,
            inside: Vec::new(),
            given: 0,
        }) as Box<dyn FrameDecoder>)
    });
    let (x, damaged) = rest(&mut Aac::open(source(&b), true, make).unwrap());
    assert!(damaged && x.len() == 30 * PER);
    assert_eq!(tries.load(Ordering::Relaxed), 3);
    let none: Make = Arc::new(|_: &Config| None);
    let refused = Aac::open(source(&b), true, none);
    assert!(matches!(refused, Err(Error::NeedsPlatform)));
}

#[test]
fn a_decoder_that_cannot_take_many_frames_gets_one_at_a_time() {
    let b = adts((0..60).map(Some));
    let asked = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&asked);
    let make: Make = Arc::new(move |config: &Config| {
        seen.lock().unwrap().push(config.alone);
        Some(Box::new(Fake {
            manner: Manner {
                silent: !config.alone,
                ..Manner::default()
            },
            rate: config.rate,
            inside: Vec::new(),
            given: 0,
        }) as Box<dyn FrameDecoder>)
    });
    let mut sound = Aac::open(source(&b), true, make).unwrap();
    let (x, damaged) = rest(&mut sound);
    assert_eq!((x.len(), damaged), (60 * PER, false));
    in_place(&x, 0, &[]);
    // Once it is known, nobody tries again.
    let asked = asked.lock().unwrap();
    assert!(asked.iter().rev().take(2).all(|alone| *alone));
    assert!(!asked[0]);
}

#[test]
fn a_rate_that_changes_on_the_way_ends_the_sound_there() {
    let b = adts((0..100).map(Some));
    let manner = Manner {
        other_rate: Some(70),
        ..Manner::default()
    };
    let mut sound = opened(&b, &manner).unwrap();
    let mut s16 = Vec::new();
    let sink = Sink::new(sound.rate(), Some(&mut s16), None, 0).unwrap();
    let done = convert(&mut sound, sink).unwrap();
    assert!(done.damaged);
    assert_eq!(done.samples, 70 * PER as u64);
}

#[test]
fn an_mp4_says_what_is_heard_of_it() {
    // The same sound with its index in one place, and in fragments, which do not
    // say that the last frame is not all sound.
    let mut sizes = Vec::new();
    for (name, want) in [("aac.m4a", 3 * 44_100), ("fragments.m4a", 130 * 1024)] {
        let b = bytes(name);
        let seen = Arc::new(Mutex::new((Vec::new(), None)));
        let notes = Arc::clone(&seen);
        struct Counts(Arc<Mutex<(Vec<usize>, Option<Config>)>>, u32);
        impl FrameDecoder for Counts {
            fn put(&mut self, frame: &[u8], out: &mut Vec<Piece>) -> Result<(), Failed> {
                let mut seen = self.0.lock().unwrap();
                seen.0.push(frame.len());
                out.push(Piece {
                    rate: self.1,
                    samples: vec![1.0; PER],
                });
                Ok(())
            }
            fn end(&mut self, _: &mut Vec<Piece>) -> Result<(), Failed> {
                Ok(())
            }
        }
        let make: Make = Arc::new(move |config: &Config| {
            let mut seen = notes.lock().unwrap();
            seen.0.clear();
            seen.1 = Some(config.clone());
            Some(Box::new(Counts(Arc::clone(&notes), config.rate)) as Box<dyn FrameDecoder>)
        });
        let mut sound = Aac::open(source(&b), false, make).unwrap();
        // The first 1024 samples only wake the decoder.
        let length = sound.length().unwrap();
        assert!(length.abs_diff(want) <= 30, "{name}: {length}");
        let (x, damaged) = rest(&mut sound);
        assert_eq!((x.len() as u64, damaged), (length, false), "{name}");
        assert!(x.iter().all(|v| *v == 1.0));
        let seen = seen.lock().unwrap();
        assert_eq!(
            seen.1,
            Some(Config {
                settings: seen.1.as_ref().unwrap().settings.clone(),
                rate: 44_100,
                channels: 2,
                alone: false,
            })
        );
        assert_eq!(seen.1.as_ref().unwrap().settings[..2], [0x12, 0x10]);
        assert_eq!(seen.0.len(), 131, "{name}");
        assert!(sizes.is_empty() || sizes == seen.0, "{name}");
        sizes.clone_from(&seen.0);
    }
}

#[test]
fn broken_files_never_stop_the_program() {
    let mut seed = 7u64;
    let mut random = move |n: usize| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed % n as u64) as usize
    };
    struct Any(u32);
    impl FrameDecoder for Any {
        fn put(&mut self, frame: &[u8], out: &mut Vec<Piece>) -> Result<(), Failed> {
            if frame.len().is_multiple_of(97) {
                return Err(Failed::Frame);
            }
            out.push(Piece {
                rate: self.0,
                samples: vec![0.5; PER],
            });
            Ok(())
        }
        fn end(&mut self, _: &mut Vec<Piece>) -> Result<(), Failed> {
            Ok(())
        }
    }
    let make: Make = Arc::new(|c: &Config| Some(Box::new(Any(c.rate)) as Box<dyn FrameDecoder>));
    for name in ["aac.m4a", "fragments.m4a", "bare.aac", "film.mp4"] {
        let whole = bytes(name);
        // The index of an MP4 is where the numbers are.
        let moov = whole.windows(4).position(|w| w == b"moov").unwrap_or(0);
        for round in 0..1_500 {
            let mut b = whole.clone();
            for _ in 0..1 + round % 4 {
                let at = moov + random((b.len() - moov).min(1_500));
                b[at] = [0, 0xff, 0x7f, 0x80, random(256) as u8][random(5)];
            }
            if round % 9 == 0 {
                b.truncate(random(b.len()));
            }
            let bare = name == "bare.aac";
            if detect(&mut Cursor::new(&b)).is_err() {
                continue;
            }
            let Ok(mut sound) = Aac::open(source(&b), bare, make.clone()) else {
                continue;
            };
            // A time that is a lie makes silence, piece by piece.
            let mut x = Vec::new();
            for _ in 0..400 {
                x.clear();
                if !matches!(sound.read(&mut x), Ok(true)) {
                    break;
                }
            }
            let _ = sound.seek(random(200_000) as u64);
            let _ = sound.read(&mut x);
        }
    }
}

#[test]
fn a_fragment_that_lies_about_its_time_is_not_believed() {
    let mut b = bytes("fragments.m4a");
    let places: Vec<usize> = (0..b.len() - 4)
        .filter(|i| &b[*i..i + 4] == b"tfdt")
        .collect();
    // One in the middle: the last frame says nothing unusual.
    let at = places[2] + 8;
    let long = b[places[2] + 4] == 1;
    b[at..at + if long { 8 } else { 4 }].fill(0xff);
    let any: Make = Arc::new(|config: &Config| {
        Some(Box::new(Fake {
            manner: Manner::default(),
            rate: config.rate,
            inside: Vec::new(),
            given: 0,
        }) as Box<dyn FrameDecoder>)
    });
    assert!(matches!(
        Aac::open(source(&b), false, any),
        Err(Error::TooLong)
    ));
}

#[test]
fn the_head_of_a_bare_frame_comes_from_the_settings() {
    let config = |settings: &[u8]| Config {
        settings: settings.to_vec(),
        rate: 44_100,
        channels: 2,
        alone: false,
    };
    // The files say the same in both ways.
    let bare = bytes("bare.aac");
    let size =
        usize::from(bare[3] & 3) << 11 | usize::from(bare[4]) << 3 | usize::from(bare[5] >> 5);
    let mono = config(&[0x12, 0x08]);
    let head = mono.bare_head(size - 7).unwrap();
    assert_eq!(head[..5], bare[..5]);
    assert_eq!(
        (head[5] >> 5, mono.bare_form()),
        (bare[5] >> 5, Some((44_100, 1)))
    );
    // The kind with an upper half says the rate of the lower one.
    let high = config(&[0x2b, 0x09, 0x88, 0x00]);
    assert_eq!(high.bare_form(), Some((24_000, 1)));
    assert_eq!(high.bare_head(100).unwrap()[..4], bytes("high.aac")[..4]);
    assert!(high.bare_head(8_184).is_some() && high.bare_head(8_185).is_none());
    // Settings that end early, a rate in full, short frames, no channels, a kind of its own.
    for other in [
        &[][..],
        &[0x12],
        &[0x17, 0x80, 0x56, 0x22, 0x08],
        &[0x12, 0x14],
        &[0x12, 0x00],
        &[0xf9, 0x46, 0x40],
    ] {
        assert_eq!(config(other).bare_head(100), None, "{other:x?}");
    }
}

#[test]
fn locked_sound_is_told_from_any_other() {
    let mut b = bytes("aac.m4a");
    assert!(!is_locked(&mut Cursor::new(&b)));
    let at = b.windows(4).position(|w| w == b"mp4a").unwrap();
    b[at..at + 4].copy_from_slice(b"drms");
    assert!(is_locked(&mut Cursor::new(&b)));
}
