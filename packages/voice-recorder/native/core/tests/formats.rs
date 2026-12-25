//! Every format that is opened here, from small files of the same three seconds
//! of sound (`common::voice`), whole, broken off and damaged.
//!
//! The files in `fixtures/` were made by ffmpeg from a 48 kHz WAV of that sound
//! with `-map_metadata -1 -fflags +bitexact -flags:a +bitexact` and:
//! `vbr.mp3` `-ar 44100 -ac 2 -q:a 6`, `untagged.mp3` `-ar 44100 -q:a 7
//! -write_xing 0`, `low.mp3` `-ar 16000 -b:a 24k`, `steady.mp3` `-ar 44100 -b:a 64k
//! -write_xing 0` (from `lossless.m4a`), `mono.flac` `-ar 16000`,
//! `stereo.ogg` `-ac 2 -c:a libvorbis -q:a 0`, `other.opus` `-c:a libopus -b:a
//! 24k`, `stereo.webm` the same with `-ac 2`, `live.webm` the same with `-b:a
//! 16k -live 1`, `lossless.m4a` `-ar 16000 -c:a alac`, `aac.m4a` `-ar 44100 -ac
//! 2`, `fragments.m4a` that with `-c copy -movflags +delay_moov -frag_duration 500000`,
//! `bare.aac` `-ar 44100`, `amr.3gp` `-ar 8000 -c:a libopencore_amrnb`.
//! `long.ogg` `-ar 8000 -c:a libvorbis -q:a 0` (from `lossless.m4a` seven times).
//! `low.aac` `-ar 24000 -c:a aac -b:a 32k` (from `lossless.m4a`).
//! `high.aac` and `high.m4a` are HE-AAC at 48 kHz from the encoder of an Android
//! phone; only the second one says so.

#![allow(clippy::unwrap_used, clippy::panic)]

mod common;

use std::fs;
use std::io::Cursor;

use common::voice;
use ieum_voice_core::Error;
use ieum_voice_core::convert::{Converted, Sink, convert};
use ieum_voice_core::formats::{Format, Info, Raw, Source, open, probe};
use ieum_voice_core::mp3::Mp3;
use ieum_voice_core::opus_file;
use ieum_voice_core::range::range;

/// The decodable files: format, rate, channels, and how many samples of 16 kHz
/// the sound may come late. An MP3 without a tag does not say its delay.
const FILES: [(&str, Format, u32, u32, i32); 9] = [
    ("vbr.mp3", Format::Mp3, 44_100, 2, 0),
    ("untagged.mp3", Format::Mp3, 44_100, 1, 401),
    ("low.mp3", Format::Mp3, 16_000, 1, 0),
    ("mono.flac", Format::Flac, 16_000, 1, 0),
    ("stereo.ogg", Format::OggVorbis, 48_000, 2, 0),
    ("other.opus", Format::OggOpus, 48_000, 1, 0),
    ("stereo.webm", Format::WebmOpus, 48_000, 2, 0),
    ("live.webm", Format::WebmOpus, 48_000, 1, 0),
    ("lossless.m4a", Format::Mp4Alac, 16_000, 1, 0),
];

/// What phones decode as well: the rate that comes out, and what is late because
/// the file does not say its delay.
const AAC: [(&str, Format, u32, u32, i32); 5] = [
    ("aac.m4a", Format::Mp4Aac, 44_100, 2, 0),
    ("fragments.m4a", Format::Mp4Aac, 44_100, 2, 0),
    ("bare.aac", Format::Aac, 44_100, 1, 371),
    ("high.m4a", Format::Mp4Aac, 48_000, 2, HIGH_LATE),
    ("high.aac", Format::Aac, 48_000, 1, HIGH_LATE),
];
/// What the decoders of computers give. A phone's may take off the 20 ms in which
/// the upper half of this kind is found.
const HIGH_LATE: i32 = 1_686;
const HIGH_EARLY: i32 = 325;

/// Whether the decoder of a system is here: on phones, and on a Mac when it is asked.
fn on_a_phone() -> bool {
    ieum_voice_core::system::decode_on_this_mac();
    !Format::Aac.needs_platform()
}

fn files() -> Vec<(&'static str, Format, u32, u32, i32)> {
    let more = AAC.iter().filter(|_| on_a_phone());
    FILES.iter().chain(more).copied().collect()
}

fn bytes(name: &str) -> Vec<u8> {
    fs::read(common::fixtures().join(name)).unwrap()
}

fn source(b: &[u8]) -> Box<dyn Source> {
    Box::new(Cursor::new(b.to_vec()))
}

fn speech(b: &[u8]) -> Result<(Vec<i16>, Converted), Error> {
    let mut sound = open(source(b), 16_000)?;
    let mut out = Vec::new();
    let sink = Sink::new(sound.rate(), Some(&mut out), None, 0)?;
    let done = convert(sound.as_mut(), sink)?;
    let x = out
        .as_chunks::<2>()
        .0
        .iter()
        .map(|b| i16::from_le_bytes(*b));
    Ok((x.collect(), done))
}

/// How many samples of 16 kHz `x` comes later than the input.
fn lag(x: &[i16]) -> i32 {
    const FROM: i32 = -500;
    const TO: i32 = 2_500;
    let part = 16_000..32_000i32;
    let input: Vec<f64> = (part.start - TO..part.end - FROM)
        .map(|i| f64::from(voice(i as u64 * 3)))
        .collect();
    let fit = |lag: i32| -> f64 {
        let (mut both, mut own) = (0f64, 1e-9f64);
        for i in part.clone() {
            let y = input[(i - lag - part.start + TO) as usize];
            both += f64::from(x[i as usize]) * y;
            own += y * y;
        }
        both / own.sqrt()
    };
    (FROM..=TO)
        .max_by(|a, b| fit(*a).total_cmp(&fit(*b)))
        .unwrap()
}

#[test]
fn aac_without_an_upper_half_keeps_its_rate() {
    on_a_phone();
    let info = probe(source(&bytes("low.aac"))).unwrap();
    assert_eq!(
        (info.format, info.sample_rate, info.channels),
        (Format::Aac, 24_000, 1)
    );
}

#[test]
fn every_format_comes_out_whole_and_on_time() {
    for (name, format, rate, channels, late) in files() {
        let b = bytes(name);
        let info = probe(source(&b)).unwrap();
        assert_eq!(
            (info.format, info.sample_rate, info.channels),
            (format, rate, channels),
            "{name}"
        );
        assert!(!info.needs_platform_decoder);
        let (x, done) = speech(&b).unwrap();
        assert!(!done.damaged, "{name}");
        assert!((47_900..=49_900).contains(&x.len()), "{name}: {}", x.len());
        if let Some(ms) = info.duration_ms {
            assert!(ms.abs_diff(x.len() as u64 / 16) <= 25, "{name}: {ms}");
        }
        let off = lag(&x) - late;
        println!("{name}: {off}");
        assert!(
            off.abs() <= if late == HIGH_LATE { HIGH_EARLY } else { 2 },
            "{name}: {off}"
        );
    }
}

#[test]
fn what_only_the_system_decodes_is_named() {
    if on_a_phone() {
        return;
    }
    for (name, format, rate, channels) in [
        ("aac.m4a", Format::Mp4Aac, 44_100, 2),
        ("bare.aac", Format::Aac, 44_100, 1),
    ] {
        let Info {
            format: f,
            sample_rate,
            channels: c,
            needs_platform_decoder,
            video,
            holes: _,
            duration_ms,
        } = probe(source(&bytes(name))).unwrap();
        assert_eq!((f, sample_rate, c), (format, rate, channels));
        assert!(needs_platform_decoder && !video);
        assert!(duration_ms.is_none_or(|ms| ms.abs_diff(3_000) < 50));
        assert!(matches!(
            open(source(&bytes(name)), 16_000),
            Err(Error::NeedsPlatform)
        ));
    }
    for b in [
        bytes("amr.3gp"),
        b"#!AMR\n\x04 and more of it".to_vec(),
        b"hello".to_vec(),
        vec![],
        vec![0; 5_000],
    ] {
        assert!(matches!(probe(source(&b)), Err(Error::Unsupported)));
    }
}

#[test]
fn a_stretch_is_the_same_as_in_the_whole() {
    let names = [
        "vbr.mp3",
        "untagged.mp3",
        "low.mp3",
        "mono.flac",
        "stereo.ogg",
        "other.opus",
        "stereo.webm",
        "lossless.m4a",
    ];
    let aac = AAC.iter().map(|f| f.0).filter(|_| on_a_phone());
    let mut sounds: Vec<Vec<u8>> = names.into_iter().chain(aac).map(bytes).collect();
    sounds.push(wav(44_100, 2, 24, false));
    let lengths: Vec<(u64, u32)> = sounds
        .iter()
        .map(|b| {
            let s = open(source(b), 48_000).unwrap();
            (s.length().unwrap(), s.rate())
        })
        .collect();
    let take = |from: u64, to: u64, rate: u32| {
        let mut out = Vec::new();
        let mut opened = 0;
        range(
            &lengths,
            &mut |i| {
                opened += 1;
                open(source(&sounds[i]), 48_000)
            },
            rate,
            (from, to),
            &mut |x| {
                out.extend_from_slice(x);
                Ok(())
            },
        )
        .unwrap();
        (out, opened)
    };
    for rate in [16_000u32, 48_000] {
        let ms = rate as usize / 1000;
        let (whole, opened) = take(0, u64::MAX, rate);
        assert_eq!(opened, sounds.len());
        let total: f64 = lengths.iter().map(|(n, r)| *n as f64 / f64::from(*r)).sum();
        assert_eq!(whole.len(), (total * f64::from(rate)).round() as usize);
        for (from, to) in [
            (0, 10),
            (1, 2),
            (500, 2_700),
            (2_900, 3_200),
            (5_990, 9_300),
            (13_333, 20_001),
            (26_000, 99_000),
        ] {
            let (x, opened) = take(from as u64, to as u64, rate);
            assert!(opened <= (to - from) / 2_900 + 2);
            let want = &whole[from * ms..(to * ms).min(whole.len())];
            assert_eq!(x.len(), want.len());
            // Opus settles instead of starting the same; the rest is equal.
            let (mut worst, mut loudest) = (0f32, 0f32);
            for (a, b) in x.iter().zip(want) {
                worst = worst.max((a - b).abs());
                loudest = loudest.max(b.abs());
            }
            assert!(
                worst <= loudest * 0.06,
                "{from}..{to} at {rate}: {worst} of {loudest}"
            );
        }
        assert!(take(99_000, 100_000, rate).0.is_empty());
        assert!(take(500, 500, rate).0.is_empty());
    }
}

/// The decoder of the system does not always say that a frame was damaged. After
/// one, a new decoder goes on; on an iPhone its first frame of the kind with an
/// upper half is filled up in front (`system/apple.rs`), and nothing moves.
#[test]
fn damaged_aac_is_silent_and_moves_nothing() {
    if !on_a_phone() {
        return;
    }
    let files = [
        ("aac.m4a", 0.45),
        ("bare.aac", 0.45),
        ("high.aac", 0.4),
        ("high.m4a", 0.4),
    ];
    for (name, from) in files {
        let whole = bytes(name);
        let (x, _) = speech(&whole).unwrap();
        for what in [0u8, 0xa5, 0xff] {
            let mut b = whole.clone();
            let at = (b.len() as f64 * from) as usize;
            b[at..at + 700].fill(what);
            let (y, done) = speech(&b).unwrap();
            assert!(done.damaged, "{name} with {what}");
            let same = y.len().abs_diff(x.len()) <= 3_000;
            assert!(same, "{name} with {what}: {} of {}", y.len(), x.len());
            if !name.ends_with(".m4a") {
                // Bare frames that are gone leave no trace of how many there were.
                continue;
            }
            assert_eq!(y.len(), x.len());
            for (i, (a, b)) in x.iter().zip(&y).enumerate() {
                let near = (17_000..30_000).contains(&i);
                assert!(
                    near || a.abs_diff(*b) < 600,
                    "{name} with {what}: {a} {b} at {i}"
                );
            }
        }
    }
}

#[test]
fn one_that_is_open_goes_to_any_place_again_and_again() {
    let names = files().into_iter().map(|f| f.0).chain(["long.ogg"]);
    for name in names {
        let mut sound = open(source(&bytes(name)), 48_000).unwrap();
        let mut whole = Vec::new();
        while sound.read(&mut whole).unwrap() {}
        let measured = sound.measure().unwrap();
        assert!(measured.abs_diff(whole.len() as u64) <= 120, "{name}");
        let loudest = whole.iter().fold(0f32, |m, v| m.max(v.abs()));
        let parts = [0.9, 0.2, 0.55, 0.0, 0.999, 0.33, 0.31, 1.0, 0.72];
        for part in parts {
            let to = (whole.len() as f64 * part) as usize;
            let at = sound.seek(to as u64).unwrap() as usize;
            assert!(at <= to, "{name}");
            if name == "long.ogg" && to > 40_000 {
                assert!(to - at < 25_000, "it went from {at} to {to}");
            }
            let end = (to + sound.rate() as usize / 2).min(whole.len());
            let mut x = Vec::new();
            while at + x.len() < end && sound.read(&mut x).unwrap() {}
            assert!(at + x.len() >= end, "{name}: {at} and {} for {to}", x.len());
            for (i, (a, b)) in x[to - at..end - at].iter().zip(&whole[to..end]).enumerate() {
                let far = (a - b).abs();
                assert!(far <= loudest * 0.06, "{name}: {far} at {to} + {i}");
            }
        }
    }
}

/// The three seconds as a WAV.
fn wav(rate: u32, channels: u16, bits: u16, float: bool) -> Vec<u8> {
    let mut data = Vec::new();
    for i in 0..3 * rate {
        let v = f64::from(voice(
            (f64::from(i) * 48_000.0 / f64::from(rate)).round() as u64
        ));
        for _ in 0..channels {
            match (bits, float) {
                (8, _) => data.push((v * 127.0 + 128.0) as u8),
                (32, true) => data.extend((v as f32).to_le_bytes()),
                (64, _) => data.extend(v.to_le_bytes()),
                _ => data
                    .extend(&((v * 2_147_483_647.0) as i32).to_le_bytes()[4 - bits as usize / 8..]),
            }
        }
    }
    let block = channels * bits / 8;
    let mut out = b"RIFF\0\0\0\0WAVEJUNK\x03\0\0\0abc\0fmt \x10\0\0\0".to_vec();
    out.extend(if float { 3u16 } else { 1 }.to_le_bytes());
    out.extend(channels.to_le_bytes());
    out.extend(rate.to_le_bytes());
    out.extend((rate * u32::from(block)).to_le_bytes());
    out.extend(block.to_le_bytes());
    out.extend(bits.to_le_bytes());
    out.extend(b"data");
    out.extend((data.len() as u32).to_le_bytes());
    out.extend(data);
    out.extend(b"LIST\x04\0\0\0abcd");
    out
}

#[test]
fn wav_in_every_size_of_number() {
    for (bits, float) in [
        (8, false),
        (16, false),
        (24, false),
        (32, false),
        (32, true),
        (64, true),
    ] {
        let b = wav(44_100, 2, bits, float);
        assert_eq!(probe(source(&b)).unwrap().duration_ms, Some(3_000));
        let (x, done) = speech(&b).unwrap();
        assert_eq!((x.len(), done.damaged), (48_000, false));
        assert_eq!(lag(&x), 0);
        let i = (16_000..32_000).max_by_key(|i| x[*i]).unwrap();
        let want = voice(i as u64 * 3) * 32_768.0;
        assert!(
            (f32::from(x[i]) - want).abs() < 600.0,
            "{bits}: {} {want}",
            x[i]
        );
    }
}

#[test]
fn wav_of_a_recorder_that_was_cut_off() {
    let b = wav(16_000, 1, 16, false);
    let at = b.windows(4).position(|w| w == b"data").unwrap() + 4;
    let end = b.len() - 12;
    for size in [0u32, 0xffff_ffff, 0x7fff_fff0] {
        let mut b = b[..end].to_vec();
        b[at..at + 4].copy_from_slice(&size.to_le_bytes());
        assert_eq!(speech(&b).unwrap().0.len(), 48_000);
    }
}

#[test]
fn bare_numbers_in_any_pieces() {
    struct Slow(Vec<u8>, usize);
    impl std::io::Read for Slow {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            let n = (self.1 * 7 % 1_013 + 1)
                .min(buf.len())
                .min(self.0.len() - self.1);
            buf[..n].copy_from_slice(&self.0[self.1..self.1 + n]);
            self.1 += n;
            Ok(n)
        }
    }
    let data: Vec<u8> = (0..3 * 44_100u64)
        .flat_map(|i| [voice(i * 160 / 147); 2])
        .flat_map(|v| v.to_le_bytes())
        .collect();
    let mut raw = Raw::new(Box::new(Slow(data, 0)), true, 44_100, 2).unwrap();
    let (mut s16, mut opus) = (Vec::new(), Vec::new());
    let sink = Sink::new(44_100, Some(&mut s16), Some(&mut opus), 5).unwrap();
    let done = convert(&mut raw, sink).unwrap();
    assert_eq!(
        done,
        Converted {
            samples: 3 * 44_100,
            damaged: false
        }
    );
    assert_eq!(s16.len(), 96_000);
    assert_eq!(
        opus_file::measure(Cursor::new(&opus)).unwrap().samples,
        3 * 48_000
    );
    assert!(lag(&speech(&opus).unwrap().0).abs() <= 1);
}

// ---- damage ----------------------------------------------------------------

fn all() -> Vec<(String, Vec<u8>)> {
    let names = [
        "vbr.mp3",
        "untagged.mp3",
        "low.mp3",
        "mono.flac",
        "stereo.ogg",
        "other.opus",
        "stereo.webm",
        "live.webm",
        "lossless.m4a",
        "aac.m4a",
        "bare.aac",
        "fragments.m4a",
        "high.m4a",
        "high.aac",
        "film.mp4",
        "amr.3gp",
    ];
    let mut list: Vec<_> = names.iter().map(|n| ((*n).to_owned(), bytes(n))).collect();
    list.push(("wav".into(), wav(8_000, 2, 16, false)));
    list
}

/// Any answer is right, but there has to be one.
fn survives(b: &[u8]) -> Option<usize> {
    let _ = probe(source(b));
    if let Ok(sound) = Mp3::open(source(b)) {
        let _ = sound.mp4_head();
    }
    let x = speech(b).ok().map(|(x, _)| x.len());
    assert!(
        x.is_none_or(|n| n < 16_000 * 3_600),
        "three seconds became an hour"
    );
    x
}

#[test]
fn files_that_break_off_give_what_they_have() {
    for (name, b) in all() {
        let mut best = 0;
        for end in (0..b.len()).step_by(b.len() / 150 + 1) {
            let n = survives(&b[..end]).unwrap_or(0);
            let there = end as f64 / b.len() as f64;
            // Two have an index at the end that their readers insist on, one a
            // page of two seconds. The rest lose a second at most.
            let coarse = [
                "lossless.m4a",
                "stereo.webm",
                "stereo.ogg",
                "aac.m4a",
                "fragments.m4a",
                "high.m4a",
            ]
            .contains(&name.as_str());
            if there > 0.5 && files().iter().any(|f| f.0 == name) && !coarse {
                assert!(
                    n as f64 > there * 48_000.0 - 17_000.0,
                    "{name}: {n} at {there}"
                );
            }
            best = best.max(n);
        }
        assert!(best < 50_000, "{name}");
    }
}

#[test]
fn damaged_bytes_never_stop_the_program() {
    let mut seed = 99u64;
    let mut random = move |n: usize| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed % n as u64) as usize
    };
    for (name, b) in all() {
        // A phone makes a decoder of the system for each of them, several times.
        let slow = on_a_phone() && (AAC.iter().any(|f| f.0 == name) || name == "film.mp4");
        for round in 0..if slow { 25 } else { 250 } {
            let mut b = b.clone();
            // Half of them in the first bytes, where the sizes are.
            for _ in 0..1 + round % 5 {
                let near = if round % 2 == 0 {
                    b.len()
                } else {
                    b.len().min(700)
                };
                let at = random(near);
                b[at] = [0, 0xff, 0x7f, 0x80, random(256) as u8][random(5)];
            }
            if round % 10 == 0 {
                let (a, z) = (random(b.len()), random(b.len()));
                b.drain(a.min(z)..a.max(z));
            }
            survives(&b);
        }
    }
}

// ---- the header that makes an MP3 seek -------------------------------------

#[test]
fn the_mp4_head_describes_the_untouched_mp3() {
    for (name, skip) in [
        ("vbr.mp3", true),
        ("untagged.mp3", false),
        ("low.mp3", true),
    ] {
        let mp3 = bytes(name);
        let sound = Mp3::open(source(&mp3)).unwrap();
        let head = sound.mp4_head().unwrap();
        let int = |at: usize| u32::from_be_bytes(head[at..at + 4].try_into().unwrap()) as usize;
        let find = |n: &[u8; 4]| head.windows(4).position(|w| w == n).unwrap() + 4;
        // The last box is the MP3 itself, to its last byte.
        assert_eq!(&head[head.len() - 4..], b"mdat");
        assert_eq!(int(head.len() - 8), mp3.len() + 8);
        let file = [&head[..], &mp3].concat();
        let (sizes, places) = (find(b"stsz"), find(b"stco"));
        let count = int(sizes + 8);
        assert_eq!(int(places + 4), 1, "one run of frames");
        let mut at = int(places + 8);
        for i in 0..count {
            assert_eq!(
                (file[at], file[at + 1] & 0xe0),
                (0xff, 0xe0),
                "{name} frame {i}"
            );
            at += int(sizes + 12 + i * 4);
        }
        assert!(at <= file.len() && file.len() - at < 2_000);
        let edit = find(b"elst");
        assert_eq!(int(edit + 12) > 0, skip);
        let duration = int(edit + 8) as f64 / f64::from(ieum_rate(&sound));
        assert!((duration - 3.0).abs() < 0.08, "{name}: {duration}");
    }
}

fn ieum_rate(sound: &Mp3) -> u32 {
    ieum_voice_core::formats::Sound::rate(sound)
}

/// 64 kbit/s: 8 bytes a millisecond.
fn with_a_hole(fill: &dyn Fn(usize) -> u8, from: usize, to: usize) -> Vec<u8> {
    let mut mp3 = bytes("steady.mp3");
    for (i, b) in mp3[from..to].iter_mut().enumerate() {
        *b = fill(i);
    }
    mp3
}

fn samples_of(mp3: &[u8]) -> (Vec<f32>, bool) {
    let mut sound = open(Box::new(Cursor::new(mp3.to_vec())), 16_000).unwrap();
    let mut x = Vec::new();
    while sound.read(&mut x).unwrap() {}
    assert_eq!(sound.length(), Some(x.len() as u64));
    (x, sound.is_damaged())
}

#[test]
fn damaged_bytes_in_the_middle_of_an_mp3_are_silent_and_move_nothing() {
    let (whole, damaged) = samples_of(&bytes("steady.mp3"));
    assert!(!damaged);
    let noise = |i: usize| (i as u32).wrapping_mul(2_654_435_761).to_le_bytes()[3];
    let fills: [&dyn Fn(usize) -> u8; 3] =
        [&|_| 0, &noise, &|i| if i % 9 == 0 { 0xff } else { 0xfb }];
    for (which, fill) in fills.iter().enumerate() {
        for (from, to) in [(4_000, 10_000), (4_555, 4_850), (2_500, 20_000)] {
            let mp3 = with_a_hole(fill, from, to);
            let (x, damaged) = samples_of(&mp3);
            assert!(damaged, "{which} {from}");
            assert_eq!(x.len(), whole.len(), "{which} {from}");
            // A few frames on both sides may miss something.
            let at = |byte: usize, ms: i64| ((byte as i64 / 8 + ms) * 441 / 10) as usize;
            assert_eq!(x[..at(from, -80)], whole[..at(from, -80)], "{which} {from}");
            let after = at(to, 160);
            let off = x[after..].iter().zip(&whole[after..]);
            assert!(
                off.map(|(a, b)| (a - b).abs()).fold(0.0, f32::max) < 0.01,
                "{which} {from}"
            );
            if to - from > 2_500 {
                let hole = &x[at(from, 80)..at(to, -80)];
                assert!(hole.iter().all(|v| *v == 0.0), "{which} {from}");
            }
        }
    }
}

#[test]
fn joined_mp3s_and_their_tags_are_not_damaged() {
    let one = bytes("steady.mp3");
    let picture = [
        &b"ID3\x03\0\0\0\x03\x10\x10"[..],
        &[7; 3 * 16_384 + 0x10 * 128 + 0x10],
    ]
    .concat();
    let old = [&b"TAG"[..], &[b' '; 125]].concat();
    let length = samples_of(&one).0.len();
    let (x, damaged) = samples_of(&[&one[..], &old, &picture, &one].concat());
    assert!(!damaged);
    assert_eq!(x.len(), 2 * length);
}

#[test]
fn an_mp3_that_broke_off_is_damaged() {
    let whole = bytes("vbr.mp3");
    assert!(!samples_of(&whole).1);
    assert!(samples_of(&whole[..whole.len() / 2]).1);
    // Frames of all sizes: how many are lost is known from the tag.
    let mut holed = whole.clone();
    let middle = whole.len() / 3..whole.len() / 2;
    holed[middle].fill(0);
    let (x, damaged) = samples_of(&holed);
    assert!(damaged && x.len() == samples_of(&whole).0.len());
}

#[test]
fn an_mp3_with_a_hole_is_told_from_one_that_broke_off() {
    let holes = |mp3: &[u8]| probe(source(mp3)).unwrap().holes;
    let whole = bytes("steady.mp3");
    let holed = with_a_hole(&|_| 0, 4_000, 10_000);
    assert!(!holes(&whole) && !holes(&whole[..9_000]) && holes(&holed));
    // Nothing would play it in time.
    let sound = Mp3::open(source(&holed)).unwrap();
    assert!(matches!(sound.mp4_head(), Err(Error::Unsupported)));
}

// ---- files made to waste time ------------------------------------------------

/// Gives up within seconds. This build is slower than the shipped one, and other
/// tests run beside it.
fn gives_up(name: &str, b: Vec<u8>) {
    let start = std::time::Instant::now();
    let mut from: Box<dyn Source> = Box::new(Cursor::new(b));
    let known = ieum_voice_core::formats::detect(&mut from);
    if known.is_ok() {
        let _ = open(from, 16_000).map(|mut s| {
            let sink = Sink::new(s.rate(), None, None, 0).unwrap();
            let _ = convert(s.as_mut(), sink);
        });
    }
    let took = start.elapsed().as_secs_f64();
    assert!(took < 10.0, "{name}: {took} s");
}

#[test]
fn files_made_to_waste_time_are_given_up() {
    const MB: usize = 1 << 20;
    gives_up(
        "empty chunks",
        [b"RIFF\0\0\0\0WAVE".to_vec(), vec![0; 64 * MB]].concat(),
    );
    gives_up("empty boxes", b"\0\0\0\x08free".repeat(8 * MB));
    let opus = bytes("other.opus");
    gives_up(
        "page starts",
        [&opus[..200], &b"OggS\0".repeat(20 * MB)].concat(),
    );
    // Page starts that claim to be as long as a page can be.
    let mut long = b"OggS\0".to_vec();
    long.resize(27, 1);
    long[26] = 255;
    long.resize(27 + 255, 255);
    gives_up(
        "long page starts",
        [&opus[..200], &long.repeat(200_000)].concat(),
    );
    gives_up(
        "an MP3 tag and junk",
        [b"ID3\x03\0\0\0\0\0\0".to_vec(), vec![0xff; 64 * MB]].concat(),
    );
    let mp3 = bytes("vbr.mp3");
    gives_up("an MP3 and junk", [&mp3[..], &vec![0xff; 64 * MB]].concat());
    // Elements of WebM that hold nothing.
    let webm = bytes("live.webm");
    gives_up(
        "empty elements",
        [&webm[..], &[0xec, 0x80].repeat(16 * MB)].concat(),
    );
    gives_up(
        "empty elements first",
        [&webm[..60], &[0xec, 0x80].repeat(16 * MB)].concat(),
    );
    let flac = bytes("mono.flac");
    gives_up(
        "empty blocks",
        [&flac[..42], &[4, 0, 0, 0].repeat(8 * MB)].concat(),
    );
}

#[test]
fn an_mp4_index_of_many_empty_boxes_is_read_once() {
    let mut b = bytes("lossless.m4a");
    let at = b.windows(4).position(|w| w == b"stbl").unwrap() - 4;
    let size = u32::from_be_bytes(b[at..at + 4].try_into().unwrap());
    let empty = b"\0\0\0\x08free".repeat(1 << 20);
    b.splice(at + 8..at + 8, empty.iter().copied());
    // Every box around it grows with it.
    for name in [b"stbl", b"minf", b"mdia", b"trak", b"moov"] {
        let at = b.windows(4).position(|w| w == name).unwrap() - 4;
        let old = u32::from_be_bytes(b[at..at + 4].try_into().unwrap());
        b[at..at + 4].copy_from_slice(&(old + empty.len() as u32).to_be_bytes());
    }
    assert!(size > 0);
    let start = std::time::Instant::now();
    let (x, _) = speech(&b).unwrap();
    assert!((47_900..=48_100).contains(&x.len()));
    assert!(start.elapsed().as_secs() < 5);
}

// ---- more than a day ----------------------------------------------------------

#[test]
fn our_own_recording_of_thirty_hours_opens_and_a_lie_does_not() {
    use ieum_voice_core::ogg::{Place, write_page};
    // A minute of nothing is the least a recording can weigh.
    let mut w = opus_file::OpusWriter::new(1, 0).unwrap();
    w.push(&vec![0.0; 48_000 * 60]).unwrap();
    assert!(w.out.len() > 2 * 60 * 100, "{}", w.out.len());

    let head = bytes("other.opus");
    let packets: Vec<Vec<u8>> = vec![vec![0x78, 1, 2, 3, 4, 5]; 25];
    let start = {
        let mut p = ieum_voice_core::ogg::Pages::new(Cursor::new(&head)).unwrap();
        p.next_page().unwrap();
        p.next_page().unwrap().unwrap().end as usize
    };
    let serial = u32::from_le_bytes(head[14..18].try_into().unwrap());
    let mut whole = head[..start].to_vec();
    let mut lie = whole.clone();
    let pages = 30 * 3_600 * 2;
    for n in 1..=pages {
        let place = Place {
            serial,
            sequence: n + 1,
            granule: u64::from(n) * 24_000,
            first: false,
            last: n == pages,
        };
        write_page(place, &packets, &mut whole);
        if n == 1 || n == pages {
            write_page(place, &packets, &mut lie);
        }
    }
    let mut sound = open(source(&whole), 16_000).unwrap();
    let length = sound.length().unwrap();
    assert!((30 * 3_600 - 1..=30 * 3_600).contains(&(length / 16_000)));
    let at = sound.seek(29 * 3_600 * 16_000).unwrap();
    assert!(at > 29 * 3_590 * 16_000);
    let mut x = Vec::new();
    assert!(sound.read(&mut x).unwrap() && !x.is_empty());
    assert!(matches!(open(source(&lie), 16_000), Err(Error::TooLong)));
}
