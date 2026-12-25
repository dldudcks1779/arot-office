//! Sound files from elsewhere: taking one into a note, and giving a stretch of
//! any sound to a player. `apps/voice/src/main/sound-files.ts` does the first on
//! a computer, and a note comes out the same on both.
//!
//! What is compressed goes into the note byte for byte. What is not, what has
//! pictures beside it, what is very large and an MP3 with a hole in the middle
//! are compressed to be heard. A sound is never held in memory as a whole.
//!
//! On an iPhone this shares the process with the recorder, and a decoder of the
//! system that falls takes both with it. So nothing is decoded while a recording
//! runs: it is refused, and what is being read makes way when one begins
//! ([`make_way`]). On Android the recorder is another process.

use std::fs::{self, File, OpenOptions};
use std::io::{self, BufWriter, ErrorKind, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError, TryLockError};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use ieum_voice_core::convert::{Converted, Sink, convert, to_s16};
use ieum_voice_core::formats::{self, Format, Info, Sound};
use ieum_voice_core::range::stretch;
use ieum_voice_core::resample::scaled;
use ieum_voice_core::span::Span;
use ieum_voice_core::{Error, RATE};
use serde::{Deserialize, Serialize};

use crate::disk;
use crate::registry::{self, Why, safely};

/// A larger one is compressed, so that the note stays one that can be opened.
const LARGEST_AS_IT_IS: u64 = 400 << 20;
/// Of the phone's storage, beyond what the sound takes.
const ROOM_TO_SPARE: u64 = 500 << 20;
/// What an hour of compressed sound takes at most.
const OPUS_BYTES_PER_HOUR: u64 = 20 << 20;
const MAX_MS: u64 = 24 * 3600 * 1000;
/// Below the highest, which takes a phone twice as long and nobody hears.
const COMPLEXITY: i32 = 5;

/// How the copy lies in the folder until [`prepare`] has looked at it.
pub const PICKED: &str = "picked";
/// The rate a player is given.
pub const PLAY_RATE: u32 = 24_000;

const DAMAGED: Why = "damaged";
const GONE: Why = "gone";
const DISK: Why = "disk";
const STOPPED: Why = "stopped";
const RECORDING: Why = "recording";
const FAILED: Why = "failed";

/// How far [`prepare`] is. There is one at a time.
static DONE: AtomicU64 = AtomicU64::new(0);
static WHOLE: AtomicU64 = AtomicU64::new(0);
static AT_WORK: Mutex<()> = Mutex::new(());
/// The folders whose [`prepare`] is to end, or not to begin: the wish may come
/// before the work.
static STOPS: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
/// Wishes for folders that never came.
const MOST_STOPS: usize = 50;

static OPEN: Mutex<Option<Open>> = Mutex::new(None);
/// When a player asked last.
static USED: Mutex<Option<Instant>> = Mutex::new(None);
static CLOSING: AtomicBool = AtomicBool::new(false);
/// So long a player may be silent before its file is let go of: a sound that was
/// deleted takes up room as long as it is open.
const IDLE: Duration = Duration::from_millis(if cfg!(test) { 200 } else { 60_000 });
/// A recording does not wait longer than this for a decoder to let go.
const PATIENCE: Duration = Duration::from_secs(2);

fn lock<T>(what: &Mutex<T>) -> MutexGuard<'_, T> {
    what.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What a note says about the sound.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prepared {
    /// In the note's folder, with `/` between the names.
    pub file: String,
    pub duration_ms: u64,
    /// Part of the file could not be read. What could be is there.
    pub damaged: bool,
}

/// A stretch of a sound, in times of its own.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stretch {
    /// Where it lies in the app's data, with `/` between the names.
    pub file: String,
    /// The first of its bytes in the file and how many there are: a sound inside a note.
    pub at: Option<u64>,
    pub length: Option<u64>,
    pub from_ms: u64,
    pub to_ms: u64,
}

/// The ending a sound gets in a note: by what it is, whatever its name said.
/// `None`: it is compressed.
fn ending(info: &Info, bytes: u64) -> Option<&'static str> {
    if bytes > LARGEST_AS_IT_IS || info.video || info.holes {
        return None;
    }
    match info.format {
        // Nothing plays ALAC everywhere.
        Format::Wav | Format::Flac | Format::Mp4Alac => None,
        Format::Mp3 => Some("mp3"),
        Format::OggVorbis => Some("ogg"),
        Format::OggOpus => Some("opus"),
        Format::WebmOpus => Some("webm"),
        Format::Mp4Aac => Some("m4a"),
        Format::Aac => Some("aac"),
    }
}

fn word(e: &Error) -> Why {
    match e {
        Error::Io(e) if e.kind() == ErrorKind::NotFound => GONE,
        Error::Io(_) => DISK,
        Error::Unsupported => "not-a-sound",
        Error::NeedsPlatform => "no-decoder",
        Error::TooLong => "too-long",
        _ => DAMAGED,
    }
}

fn disk(e: io::Error) -> Why {
    word(&Error::Io(e))
}

/// Passes a sound on, counts what went by, and ends when somebody asks for it.
struct Counted<'a>(Box<dyn Sound>, &'a Path);

impl Sound for Counted<'_> {
    fn rate(&self) -> u32 {
        self.0.rate()
    }

    fn channels(&self) -> u32 {
        self.0.channels()
    }

    fn length(&self) -> Option<u64> {
        self.0.length()
    }

    fn has_holes(&self) -> bool {
        self.0.has_holes()
    }

    fn is_damaged(&self) -> bool {
        self.0.is_damaged()
    }

    fn seek(&mut self, to: u64) -> Result<u64, Error> {
        self.0.seek(to)
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool, Error> {
        if registry::recording() || is_stopped(self.1) {
            return Err(Error::Closed);
        }
        let before = out.len();
        let more = self.0.read(out);
        DONE.fetch_add((out.len() - before) as u64, Ordering::Relaxed);
        more
    }
}

fn opened(path: &Path, part: Option<(u64, u64)>, rate: u32) -> Result<Box<dyn Sound>, Error> {
    formats::open(Box::new(Span::open(path, part)?), rate)
}

/// Takes the file `audio/picked` of a work folder into its note: says what it
/// is, reads it once from end to end, and gives it the name it keeps. On any
/// failure nothing of it is left.
pub fn prepare(folder: &Path) -> Result<Prepared, Why> {
    let _one = lock(&AT_WORK);
    let audio = folder.join("audio");
    let picked = audio.join(PICKED);
    let made = audio.join("0001.opus");
    let done = safely(Err(DAMAGED), || take(folder, &audio, &picked, &made));
    // What is said of the next one begins at nothing.
    DONE.store(0, Ordering::Relaxed);
    WHOLE.store(0, Ordering::Relaxed);
    lock(&STOPS).retain(|f| f != folder);
    if done.is_err() {
        let _ = fs::remove_file(&made);
        let _ = fs::remove_file(&picked);
    }
    done
}

/// Why [`Counted`] gave up.
fn ended() -> Why {
    if registry::recording() {
        RECORDING
    } else {
        STOPPED
    }
}

fn take(folder: &Path, audio: &Path, picked: &Path, made: &Path) -> Result<Prepared, Why> {
    if registry::recording() || is_stopped(folder) {
        return Err(ended());
    }
    let bytes = fs::metadata(picked).map_err(disk)?.len();
    if bytes == 0 {
        return Err("empty");
    }
    let source = || Span::open(picked, None).map_err(Error::from);
    let info = match source().and_then(|from| formats::probe(Box::new(from))) {
        Ok(info) => info,
        Err(Error::Unsupported) => {
            let mut from = source().map_err(|e| word(&e))?;
            return Err(if formats::is_amr(&mut from) {
                "amr"
            } else if formats::is_locked(&mut from) {
                "drm"
            } else {
                "not-a-sound"
            });
        }
        Err(e) => return Err(word(&e)),
    };
    match info.duration_ms {
        Some(0) => return Err("empty"),
        Some(ms) if ms > MAX_MS => return Err("too-long"),
        _ => {}
    }
    let ending = ending(&info, bytes);
    if ending.is_none() {
        let hours = info.duration_ms.unwrap_or(0) / 3_600_000 + 1;
        let need = hours * OPUS_BYTES_PER_HOUR + ROOM_TO_SPARE;
        if disk::free(audio).is_some_and(|free| free < need) {
            return Err(DISK);
        }
    }
    let sound = opened(picked, None, RATE).map_err(|e| word(&e))?;
    let rate = sound.rate();
    WHOLE.store(sound.length().unwrap_or(0), Ordering::Relaxed);
    let mut sound = Counted(sound, folder);
    let read = if ending.is_some() {
        Sink::new(rate, None, None, 0).and_then(|sink| convert(&mut sound, sink))
    } else {
        compress(&mut sound, made)
    };
    let Converted { samples, damaged } = read.map_err(|e| match e {
        Error::Closed => ended(),
        e => word(&e),
    })?;
    let file = match ending {
        Some(ending) => {
            let file = format!("0001.{ending}");
            fs::rename(picked, audio.join(&file)).map_err(disk)?;
            file
        }
        None => {
            fs::remove_file(picked).map_err(disk)?;
            "0001.opus".to_owned()
        }
    };
    Ok(Prepared {
        file: format!("audio/{file}"),
        duration_ms: scaled(samples, 1000, u64::from(rate)),
        damaged,
    })
}

fn compress(sound: &mut dyn Sound, to: &Path) -> Result<Converted, Error> {
    let file = OpenOptions::new().write(true).create_new(true).open(to)?;
    let mut file = BufWriter::with_capacity(1 << 16, file);
    let sink = Sink::new(sound.rate(), None, Some(&mut file), COMPLEXITY)?;
    let done = convert(sound, sink)?;
    // It becomes part of a note.
    file.get_ref().sync_all()?;
    Ok(done)
}

/// Samples that [`prepare`] has read, and how many there are, 0 when the file
/// does not say it.
pub fn progress() -> (u64, u64) {
    let whole = WHOLE.load(Ordering::Relaxed);
    let done = DONE.load(Ordering::Relaxed);
    (if whole > 0 { done.min(whole) } else { done }, whole)
}

/// Ends the [`prepare`] of a folder, or lets it not begin.
pub fn stop(folder: &Path) {
    let mut stops = lock(&STOPS);
    if stops.len() == MOST_STOPS {
        stops.remove(0);
    }
    stops.push(folder.to_path_buf());
}

fn is_stopped(folder: &Path) -> bool {
    lock(&STOPS).iter().any(|f| f == folder)
}

/// Waits until no decoder runs here any more. Whoever calls has made sure that
/// [`registry::recording`] says so, and nothing new begins.
pub fn make_way() {
    let until = Instant::now() + PATIENCE;
    while Instant::now() < until {
        let quiet = !matches!(AT_WORK.try_lock(), Err(TryLockError::WouldBlock));
        let closed = match OPEN.try_lock() {
            Ok(mut open) => {
                *open = None;
                true
            }
            Err(TryLockError::Poisoned(open)) => {
                *open.into_inner() = None;
                true
            }
            Err(TryLockError::WouldBlock) => false,
        };
        if quiet && closed {
            return;
        }
        thread::sleep(Duration::from_millis(5));
    }
}

/// The sound a player asked for last. It asks for one stretch after the other,
/// and finding the way in a long file takes longer than decoding a stretch.
struct Open {
    key: Key,
    sound: Box<dyn Sound>,
    length: u64,
}

/// The file with its size and time: another one may have taken its name.
#[derive(PartialEq, Eq)]
struct Key(PathBuf, Option<(u64, u64)>, u64, Option<SystemTime>);

/// Lets go of the file, which somebody may want to delete.
pub fn close() {
    *lock(&OPEN) = None;
}

/// Does that when no player has asked for a while.
fn close_later() {
    *lock(&USED) = Some(Instant::now());
    if CLOSING.swap(true, Ordering::SeqCst) {
        return;
    }
    let wait = || {
        loop {
            let quiet = lock(&USED).map_or(IDLE, |t| t.elapsed());
            if let Some(left) = IDLE.checked_sub(quiet).filter(|d| !d.is_zero()) {
                thread::sleep(left);
                continue;
            }
            // A player that asks meanwhile holds the file and says so first: it
            // is let go only when that is still a while ago.
            let mut open = lock(&OPEN);
            if lock(&USED).is_some_and(|t| t.elapsed() < IDLE) {
                continue;
            }
            // Before the file is free, so that the next player waits for a new one.
            CLOSING.store(false, Ordering::SeqCst);
            safely((), || *open = None);
            break;
        }
    };
    if thread::Builder::new().spawn(wait).is_err() {
        CLOSING.store(false, Ordering::SeqCst);
    }
}

/// A file inside `data`, or `None` for a name that leads out of it.
fn inside(data: &Path, file: &str) -> Option<PathBuf> {
    let name = Path::new(file);
    let plain = name.components().all(|c| matches!(c, Component::Normal(_)));
    let fine = plain && !file.is_empty() && !file.contains([':', '\\']);
    fine.then(|| data.join(name))
}

/// Writes a stretch as a whole WAV file: one channel of 16 bits at
/// [`PLAY_RATE`]. What lies behind the end of the sound is left out.
pub fn play(data: &Path, what: &Stretch, to: &Path) -> Result<(), Why> {
    let mut open = lock(&OPEN);
    // A player is using it; one that waits to let it go sees this.
    *lock(&USED) = Some(Instant::now());
    let done = safely(Err(DAMAGED), || {
        let samples = read(data, what, &mut open)?;
        let mut file = File::create(to).map_err(disk)?;
        file.write_all(&wav_head(samples.len()))
            .and_then(|()| file.write_all(&samples))
            .map_err(|_| DISK)
    });
    if done.is_err() {
        *open = None;
        let _ = fs::remove_file(to);
    } else {
        close_later();
    }
    done
}

fn read(data: &Path, what: &Stretch, open: &mut Option<Open>) -> Result<Vec<u8>, Why> {
    if registry::recording() {
        return Err(RECORDING);
    }
    let path = inside(data, &what.file).ok_or(GONE)?;
    let about = fs::metadata(&path).map_err(disk)?;
    let part = what.at.zip(what.length);
    let key = Key(path, part, about.len(), about.modified().ok());
    if open.as_ref().is_none_or(|o| o.key != key) {
        *open = None;
        let mut sound = opened(&key.0, part, PLAY_RATE).map_err(|e| word(&e))?;
        let length = sound.measure().map_err(|e| word(&e))?;
        *open = Some(Open { key, sound, length });
    }
    let open = open.as_mut().ok_or(FAILED)?;
    let own = (open.length, open.sound.rate());
    let mut bytes = Vec::new();
    stretch(
        open.sound.as_mut(),
        own,
        PLAY_RATE,
        (what.from_ms, what.to_ms),
        &mut |x| {
            if registry::recording() {
                return Err(Error::Closed);
            }
            bytes.extend(x.iter().flat_map(|v| to_s16(*v).to_le_bytes()));
            Ok(())
        },
    )
    .map_err(|e| match e {
        Error::Closed => RECORDING,
        e => word(&e),
    })?;
    Ok(bytes)
}

fn wav_head(bytes: usize) -> Vec<u8> {
    let bytes = u32::try_from(bytes).unwrap_or(u32::MAX - 36);
    let mut head = b"RIFF".to_vec();
    head.extend((bytes + 36).to_le_bytes());
    head.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    head.extend(PLAY_RATE.to_le_bytes());
    head.extend((PLAY_RATE * 2).to_le_bytes());
    head.extend(b"\x02\0\x10\0data");
    head.extend(bytes.to_le_bytes());
    head
}

/// What the doors to Kotlin and Swift say: JSON, with the word when it went wrong.
pub mod door {
    use super::{Path, Stretch, safely};
    use serde::Serialize;
    use serde_json::{Value, json};

    fn answer<T: Serialize>(done: Result<T, super::Why>) -> String {
        let value = match done {
            Ok(done) => json!({ "ok": done }),
            Err(why) => json!({ "why": why }),
        };
        value.to_string()
    }

    pub fn prepare(folder: &str) -> String {
        answer(super::prepare(Path::new(folder)))
    }

    /// `what` is a [`Stretch`].
    pub fn play(data: &str, what: &str, to: &str) -> String {
        answer(
            serde_json::from_str::<Stretch>(what)
                .map_err(|_| super::FAILED)
                .and_then(|what| super::play(Path::new(data), &what, Path::new(to))),
        )
    }

    pub fn stop(folder: &str) {
        safely((), || super::stop(Path::new(folder)));
    }

    pub fn progress() -> String {
        let (done, whole) = super::progress();
        let state: Value = json!({ "done": done, "whole": whole });
        safely(String::new(), || state.to_string())
    }
}

#[cfg(test)]
pub mod tests;
