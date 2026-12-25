//! The sound of a note as 16 kHz mono samples, a stretch at a time.
//!
//! A note's sound lies in one or more files, one after another: what was recorded
//! or put in as it was, and sound that was decoded beforehand, as bare numbers.
//! However many samples a file turns out to hold, a stretch has exactly 16 for
//! every millisecond, so a word's place in the samples is its place in the note.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};

use ieum_voice_core::convert::{SPEECH_RATE, to_s16};
use ieum_voice_core::formats;
use ieum_voice_core::range;
use ieum_voice_core::span::Span;
use ieum_voice_core::{Error, RATE as OPUS_RATE};
use serde::Deserialize;

use crate::Trouble;

pub const RATE: usize = SPEECH_RATE as usize;
pub const PER_MS: usize = RATE / 1000;

/// One file of a sound, or a part of a file.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sound {
    /// Where it lies in the app's data, with `/` between the names.
    pub file: String,
    /// Where it begins in the whole.
    pub start_ms: u64,
    pub duration_ms: u64,
    /// The first of its bytes in the file and how many there are: a sound inside a note.
    pub at: Option<u64>,
    pub length: Option<u64>,
    /// 16 kHz mono 16-bit numbers without any head.
    #[serde(default)]
    pub raw: bool,
}

/// A file inside `data`, or `None` for a name that leads out of it. The app gives
/// no name with `:` or `\`, which only Windows reads as more than a letter.
fn inside(data: &Path, file: &str) -> Option<PathBuf> {
    if file.contains([':', '\\']) {
        return None;
    }
    let file = Path::new(file);
    let plain = file.components().all(|c| matches!(c, Component::Normal(_)));
    (plain && file.components().next().is_some()).then(|| data.join(file))
}

/// A file that is open, with its length in samples. It stays open: in a long one
/// finding the way in takes longer than reading a stretch.
type Open = (Box<dyn formats::Sound>, u64);

pub struct Sounds {
    sounds: Vec<(Sound, PathBuf, Option<Open>)>,
}

impl Sounds {
    pub fn new(data: &Path, sounds: &[Sound]) -> Result<Self, Trouble> {
        let placed = sounds.iter().map(|sound| {
            let path = inside(data, &sound.file).ok_or(Trouble::Sound)?;
            Ok((sound.clone(), path, None))
        });
        Ok(Self {
            sounds: placed.collect::<Result<_, Trouble>>()?,
        })
    }

    /// The note from `from_ms` to `to_ms`. Where there is no sound, there is silence.
    pub fn read(&mut self, from_ms: u64, to_ms: u64) -> Result<Vec<f32>, Trouble> {
        let samples = |ms: u64| ms as usize * PER_MS;
        let mut out = Vec::with_capacity(samples(to_ms.saturating_sub(from_ms)));
        for (sound, path, open) in &mut self.sounds {
            let from = from_ms.max(sound.start_ms);
            let to = to_ms.min(sound.start_ms.saturating_add(sound.duration_ms));
            if from >= to {
                continue;
            }
            out.resize(samples(from - from_ms), 0.0);
            let stretch = (from - sound.start_ms, to - sound.start_ms);
            let read = if sound.raw {
                numbers(sound, path, stretch, &mut out)
            } else {
                packed(sound, path, open, stretch, &mut out)
            };
            read.map_err(|_| Trouble::Sound)?;
            // However many came, what follows stays where it is.
            out.resize(samples(to - from_ms), 0.0);
        }
        out.resize(samples(to_ms.saturating_sub(from_ms)), 0.0);
        Ok(out)
    }
}

fn numbers(
    sound: &Sound,
    path: &Path,
    (from, to): (u64, u64),
    out: &mut Vec<f32>,
) -> Result<(), Error> {
    const SIZE: u64 = PER_MS as u64 * 2;
    let end = (to * SIZE).min(sound.length.unwrap_or(u64::MAX));
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(sound.at.unwrap_or(0) + from * SIZE))?;
    let mut bytes = Vec::new();
    file.take(end.saturating_sub(from * SIZE))
        .read_to_end(&mut bytes)?;
    let (pairs, _) = bytes.as_chunks();
    let values = pairs.iter().map(|b| i16::from_le_bytes(*b));
    out.extend(values.map(|v| f32::from(v) / 32_768.0));
    Ok(())
}

fn packed(
    sound: &Sound,
    path: &Path,
    open: &mut Option<Open>,
    stretch: (u64, u64),
    out: &mut Vec<f32>,
) -> Result<(), Error> {
    let (opened, length) = match open {
        Some(open) => open,
        None => {
            let from = Span::open(path, sound.at.zip(sound.length))?;
            let mut opened = formats::open(Box::new(from), OPUS_RATE)?;
            let length = opened.measure()?;
            open.insert((opened, length))
        }
    };
    let own = (*length, opened.rate());
    range::stretch(opened.as_mut(), own, SPEECH_RATE, stretch, &mut |x| {
        // The steps a computer hears, which gets them as 16-bit numbers.
        out.extend(x.iter().map(|v| f32::from(to_s16(*v)) / 32_768.0));
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// Samples that count up, so that each tells its place.
    fn counting(from: i16, count: i16) -> Vec<u8> {
        (from..from + count).flat_map(i16::to_le_bytes).collect()
    }
    fn counted(from: i16, count: i16) -> Vec<i32> {
        (from..from + count).map(i32::from).collect()
    }
    fn raw(file: &str, start_ms: u64, duration_ms: u64) -> Sound {
        Sound {
            file: file.into(),
            start_ms,
            duration_ms,
            at: None,
            length: None,
            raw: true,
        }
    }
    fn read(dir: &Path, sounds: &[Sound], from: u64, to: u64) -> Vec<i32> {
        let pcm = Sounds::new(dir, sounds).unwrap().read(from, to).unwrap();
        pcm.iter().map(|x| (x * 32_768.0) as i32).collect()
    }

    #[test]
    fn it_goes_from_one_file_to_the_next_each_sample_at_its_place() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("one"), counting(0, 1600)).unwrap();
        // A sound inside a note: it begins behind other bytes.
        let inside = [vec![0; 7], counting(1600, 1600), vec![0; 9]].concat();
        fs::write(dir.path().join("two"), inside).unwrap();
        let two = Sound {
            at: Some(7),
            length: Some(3200),
            ..raw("two", 100, 100)
        };
        let sounds = [raw("one", 0, 100), two];
        assert_eq!(read(dir.path(), &sounds, 90, 110), counted(1440, 320));
        assert_eq!(read(dir.path(), &sounds, 30, 200), counted(480, 2720));
    }

    #[test]
    fn a_file_that_is_too_short_moves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("short"), counting(1, 10)).unwrap();
        fs::write(dir.path().join("next"), counting(500, 160)).unwrap();
        let all = read(dir.path(), &[raw("short", 0, 5), raw("next", 5, 10)], 0, 20);
        assert_eq!(all.len(), 320);
        assert_eq!(all[..11], [counted(1, 10), vec![0]].concat());
        assert_eq!(all[80..240], counted(500, 160));
        assert!(all[240..].iter().all(|x| *x == 0));
    }

    #[test]
    fn a_file_that_is_not_there_is_an_error_and_not_silence() {
        let dir = tempfile::tempdir().unwrap();
        for raw_file in [true, false] {
            let sound = Sound {
                raw: raw_file,
                ..raw("none", 0, 9)
            };
            assert!(
                Sounds::new(dir.path(), &[sound])
                    .unwrap()
                    .read(0, 9)
                    .is_err()
            );
        }
    }

    #[test]
    fn a_name_cannot_lead_out_of_the_apps_data() {
        for file in [
            "../x",
            "a/../../x",
            "/etc/hosts",
            "C:/x",
            "a\\..\\..\\x",
            "",
            "a/./../b",
        ] {
            assert!(
                Sounds::new(Path::new("data"), &[raw(file, 0, 1)]).is_err(),
                "{file}"
            );
        }
        assert!(
            Sounds::new(
                Path::new("data"),
                &[raw("voice/sessions/a/audio/0001.opus", 0, 1)]
            )
            .is_ok()
        );
    }

    #[test]
    fn a_packed_sound_is_unpacked_where_it_lies() {
        let dir = tempfile::tempdir().unwrap();
        let pcm = counting(0, 16_000);
        let mut wav = b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0".to_vec();
        wav.extend(16_000u32.to_le_bytes());
        wav.extend(32_000u32.to_le_bytes());
        wav.extend(b"\x02\0\x10\0data");
        wav.extend((pcm.len() as u32).to_le_bytes());
        wav.extend(pcm);
        let size = wav.len() as u32 - 8;
        wav[4..8].copy_from_slice(&size.to_le_bytes());
        let length = Some(wav.len() as u64);
        fs::write(dir.path().join("note"), [vec![1; 5], wav].concat()).unwrap();
        let sound = Sound {
            raw: false,
            at: Some(5),
            length,
            ..raw("note", 1000, 1000)
        };
        assert_eq!(read(dir.path(), &[sound], 1500, 1600), counted(8000, 1600));
    }
}
