//! `session.json`, the recorder's account of a session folder, and opening a
//! folder again after the recorder or the power went away.
//!
//! The sound files are the truth. `session.json` adds what they cannot say:
//! the breaks, the question that is open, and when it happened. Every time in
//! it is note time in whole milliseconds, counted from the start of this
//! folder's sound, unless the name says otherwise.
//!
//! ```json
//! {
//!   "version": 1,
//!   "state": "recording",
//!   "startedAt": "2026-12-20T05:30:00.000Z",
//!   "durationMs": 3723400,
//!   "soundUntil": "2026-12-20T06:35:12.400Z",
//!   "microphone": { "id": "usb-1", "name": "USB microphone" },
//!   "gaps": [{ "atMs": 60000, "lengthMs": 180000, "reason": "call" }],
//!   "openGap": { "atMs": 3723400, "reason": "microphone", "since": "2026-12-20T06:35:12.400Z" },
//!   "audio": [{ "file": "audio/0001.opus", "startMs": 0, "durationMs": 3723400 }],
//!   "confirmFromMs": 60000,
//!   "finishReason": "person",
//!   "cutAtSample": 2880000
//! }
//! ```
//!
//! Several `gaps` may lie at one time, in the order they happened: a pause, and then
//! a microphone that did not come back.
//!
//! `openGap`, `confirmFromMs`, `finishReason`, `microphone` and `cutAtSample`
//! are left out when there is nothing to say; `soundUntil` is missing only in a
//! file that [`recover`] had to make up. `cutAtSample` appears only while a
//! discarded part is being cut off.
//!
//! Beside it lies `recorder.lock`, an empty file that a live recorder keeps
//! locked through the system. It may stay, and goes with the folder. An iPhone
//! has none (`disk.rs`).
//!
//! While a recording runs, `durationMs`, `soundUntil` and `audio` are a few
//! seconds old; everything else is written as soon as it changes. While something
//! is being missed it is written every minute all the same: how old the file is
//! then says how long the recorder lived to miss it.

use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::clock::{from_iso, to_iso};
use crate::disk::{Disk, Handle, Lock, Real, patiently};
use crate::machine::is_rest;
use crate::opus_file::{self, Measured};
use crate::{Error, PER_MS, Result};

pub const VERSION: u32 = 1;
pub const FILE: &str = "session.json";
const TEMPORARY: &str = "session.json.tmp";
const AUDIO: &str = "audio";
/// The extension of a sound file's bytes as they were before its lost head was
/// written anew. It stays beside the mended file and goes with the folder.
pub const DAMAGED: &str = "damaged";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum State {
    Recording,
    /// A person paused it.
    Paused,
    /// No sound comes in: a call, a missing microphone, or one being opened.
    WaitingMicrophone,
    /// The phone lets it go on only once a person opens the app.
    WaitingUser,
    /// The computer slept for long, and a person has to say how to go on.
    Asking,
    Finished,
    /// Written by a newer version. Such a folder is recovered, never continued.
    #[default]
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "String", into = "String")]
pub enum Reason {
    Pause,
    Call,
    Microphone,
    Sleep,
    Recorder,
    System,
    Other(String),
}

impl From<String> for Reason {
    fn from(s: String) -> Self {
        match s.as_str() {
            "pause" => Reason::Pause,
            "call" => Reason::Call,
            "microphone" => Reason::Microphone,
            "sleep" => Reason::Sleep,
            "recorder" => Reason::Recorder,
            "system" => Reason::System,
            _ => Reason::Other(s),
        }
    }
}

impl From<Reason> for String {
    fn from(r: Reason) -> Self {
        match r {
            Reason::Pause => "pause".into(),
            Reason::Call => "call".into(),
            Reason::Microphone => "microphone".into(),
            Reason::Sleep => "sleep".into(),
            Reason::Recorder => "recorder".into(),
            Reason::System => "system".into(),
            Reason::Other(s) => s,
        }
    }
}

/// Why a recording ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FinishReason {
    Person,
    /// The app was gone for too long.
    AppAbsent,
    /// The disk is full, or does not take the sound any more.
    Disk,
    /// The computer is shutting down or the person is signing out.
    System,
    /// Ended by [`recover`], not by the recorder.
    Recovered,
    #[serde(other)]
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Device {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Gap {
    pub at_ms: u64,
    pub length_ms: u64,
    pub reason: Reason,
}

/// A break that has not ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenGap {
    pub at_ms: u64,
    pub reason: Reason,
    /// ISO 8601.
    pub since: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Piece {
    /// `audio/0001.opus`, always with a forward slash.
    pub file: String,
    pub start_ms: u64,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Session {
    pub version: u32,
    pub state: State,
    pub started_at: String,
    pub duration_ms: u64,
    /// The wall clock at `duration_ms`. Before any sound: when it was begun.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sound_until: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub microphone: Option<Device>,
    pub gaps: Vec<Gap>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub open_gap: Option<OpenGap>,
    pub audio: Vec<Piece>,
    /// Recording went on by itself after a long break at this time, and nobody
    /// has said yet whether to keep what came after.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confirm_from_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finish_reason: Option<FinishReason>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cut_at_sample: Option<u64>,
    /// Keys this version does not know.
    #[serde(flatten)]
    pub unknown: Map<String, Value>,
}

impl Default for Session {
    fn default() -> Self {
        Self {
            version: VERSION,
            state: State::Unknown,
            started_at: to_iso(0),
            duration_ms: 0,
            sound_until: None,
            microphone: None,
            gaps: Vec::new(),
            open_gap: None,
            audio: Vec::new(),
            confirm_from_ms: None,
            finish_reason: None,
            cut_at_sample: None,
            unknown: Map::new(),
        }
    }
}

/// A sound file of a session, with its length in samples.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sound {
    pub number: u32,
    pub samples: u64,
}

impl Sound {
    #[must_use]
    pub fn name(&self) -> String {
        file_name(self.number)
    }
}

pub(crate) fn file_name(number: u32) -> String {
    format!("{AUDIO}/{number:04}.opus")
}

/// Pieces that follow each other without a hole in whole milliseconds, however
/// many there are: each starts where the exact sum of those before it falls.
#[must_use]
pub fn pieces(sounds: &[Sound]) -> Vec<Piece> {
    let mut sum = 0;
    sounds
        .iter()
        .filter(|s| s.samples > 0)
        .map(|s| {
            let start_ms = sum / PER_MS;
            sum += s.samples;
            Piece {
                file: s.name(),
                start_ms,
                duration_ms: sum / PER_MS - start_ms,
            }
        })
        .collect()
}

/// Reads `session.json`. `None` when there is none or it cannot be understood.
/// Not being able to read it is an error: taking that for a missing file would
/// let the next write destroy what it says.
///
/// Of a file from a newer version only what still fits is there, but its
/// `version` always is.
pub fn read(dir: &Path) -> Result<Option<Session>> {
    patiently(|| match fs::read(dir.join(FILE)) {
        Ok(bytes) => Ok(parse(&bytes)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    })
}

fn parse(bytes: &[u8]) -> Option<Session> {
    let mut value: Value = serde_json::from_slice(bytes).ok()?;
    // On its own and first: the rest may look different in a newer version.
    let version = match value.as_object()?.get("version") {
        None => VERSION,
        Some(v) => v
            .as_u64()
            .map_or(u32::MAX, |v| u32::try_from(v).unwrap_or(u32::MAX)),
    };
    value["version"] = version.into();
    match serde_json::from_value(value) {
        Ok(session) => Some(session),
        Err(_) if version > VERSION => Some(Session {
            version,
            ..Session::default()
        }),
        Err(_) => None,
    }
}

/// Replaces `session.json` in one step: whoever reads it sees the old one or
/// the new one. On Windows this fails while another program keeps the file open
/// without sharing it; the caller tries again later.
pub(crate) fn write(disk: &dyn Disk, dir: &Path, json: &[u8]) -> Result<()> {
    replace(disk, &dir.join(FILE), &dir.join(TEMPORARY), |f| {
        Ok(f.write_all(json)?)
    })
}

fn replace(
    disk: &dyn Disk,
    path: &Path,
    temporary: &Path,
    fill: impl FnOnce(&mut dyn Handle) -> Result<()>,
) -> Result<()> {
    let mut file = disk.create(temporary, false)?;
    fill(file.as_mut())?;
    // Before the rename: a power cut must not leave the new name on nothing.
    file.sync()?;
    drop(file);
    disk.rename(temporary, path)?;
    sync_dir(path.parent());
    Ok(())
}

/// Makes a new or renamed file survive a power cut. Windows does it by itself.
pub(crate) fn sync_dir(dir: Option<&Path>) {
    #[cfg(unix)]
    if let Some(dir) = dir.and_then(|d| File::open(d).ok()) {
        // Some file systems refuse this; there is nothing more to do then.
        let _ = dir.sync_all();
    }
    #[cfg(not(unix))]
    let _ = dir;
}

/// The numbers of the sound files in the folder, in order.
fn numbers(dir: &Path) -> io::Result<Vec<u32>> {
    let mut found = Vec::new();
    let entries = match fs::read_dir(dir.join(AUDIO)) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(found),
        Err(e) => return Err(e),
    };
    for entry in entries {
        let name = entry?.file_name();
        let number = name.to_str().and_then(|n| n.strip_suffix(".opus"));
        if let Some(n) = number.filter(|n| n.len() >= 4 && n.bytes().all(|b| b.is_ascii_digit())) {
            found.extend(n.parse::<u32>().ok());
        }
    }
    found.sort_unstable();
    Ok(found)
}

pub(crate) struct Opened {
    /// As it is in the file. `None` when that is missing or makes no sense.
    pub session: Option<Session>,
    pub sounds: Vec<Sound>,
    /// The first number no file has.
    pub next: u32,
}

/// Measures every sound file, drops the half page a crash left at its end, and
/// carries out a cut that was begun.
pub(crate) fn open(dir: &Path) -> Result<Opened> {
    let session = read(dir)?;
    let newer = session.as_ref().is_some_and(|s| s.version > VERSION);
    let numbers = patiently(|| Ok(numbers(dir)?))?;
    let mut sounds = Vec::new();
    for number in &numbers {
        let path = dir.join(file_name(*number));
        let mut measured = patiently(|| opus_file::measure(File::open(&path)?));
        let silent = matches!(
            measured,
            Ok(Measured { samples: 0, .. }) | Err(Error::Damaged)
        );
        if silent && !newer {
            match patiently(|| mend(&path)) {
                Ok(true) => measured = patiently(|| opus_file::measure(File::open(&path)?)),
                Ok(false) => {}
                // Mending is more than there was before: what fails leaves the
                // file as it was, without sound, and the folder opens.
                Err(e) => {
                    for left in temporaries(&path) {
                        let _ = fs::remove_file(left);
                    }
                    eprintln!("a sound file whose head is lost was not mended: {e}");
                }
            }
        }
        let Measured { samples, bytes } = match measured {
            Ok(m) => m,
            // No page of it is whole. It stays where it is, but holds no sound.
            Err(Error::Damaged | Error::Unsupported) => continue,
            Err(e) => return Err(e),
        };
        if !newer && fs::metadata(&path)?.len() > bytes {
            // Tidiness only: every reader here stops at the last whole page, so
            // another program holding the file must not stop a recording.
            let file = OpenOptions::new().write(true).open(&path);
            let _ = file.and_then(|f| {
                // It goes on saying when the last sound came.
                let changed = f.metadata()?.modified();
                f.set_len(bytes)?;
                changed.and_then(|t| f.set_modified(t))?;
                f.sync_all()
            });
        }
        sounds.push(Sound {
            number: *number,
            samples,
        });
    }
    if let Some(keep) = session
        .as_ref()
        .and_then(|s| s.cut_at_sample)
        .filter(|_| !newer)
    {
        sounds = patiently(|| cut(&Real, dir, &sounds, keep))?;
    }
    Ok(Opened {
        session,
        next: numbers.last().map_or(1, |n| n.saturating_add(1)),
        sounds,
    })
}

/// Writes a sound file whose head is lost anew, so that all but its damaged pages
/// is heard again (`opus_file::mend`). Its bytes as they were are kept first,
/// beside it. `false` when there is nothing to mend.
fn mend(path: &Path) -> Result<bool> {
    match opus_file::mend(BufReader::new(File::open(path)?), &mut io::sink()) {
        Ok(()) => {}
        Err(Error::Damaged | Error::Unsupported) => return Ok(false),
        Err(e) => return Err(e),
    }
    // A file that was mended once and lost its head again is kept a second time.
    let copies = kept_copies(path);
    if !copies.iter().any(|copy| same_bytes(path, copy)) {
        let Some(free) = copies.iter().find(|c| !c.exists()) else {
            return Ok(false);
        };
        replace(&Real, free, &temporary(free), |to| {
            io::copy(&mut File::open(path)?, to)?;
            Ok(())
        })?;
    }
    replace(&Real, path, &path.with_extension("tmp"), |to| {
        let mut to = io::BufWriter::new(to);
        opus_file::mend(BufReader::new(File::open(path)?), &mut to)?;
        Ok(to.flush()?)
    })?;
    Ok(true)
}

/// Where the bytes of a sound file are kept before it is mended: [`DAMAGED`],
/// and for one that lost its head again `damaged.2` and so on.
fn kept_copies(path: &Path) -> Vec<PathBuf> {
    let first = path.with_extension(DAMAGED);
    let more = (2..10).map(|n| path.with_extension(format!("{DAMAGED}.{n}")));
    std::iter::once(first).chain(more).collect()
}

/// Read piece by piece: a recording can be long.
fn same_bytes(a: &Path, b: &Path) -> bool {
    let open = |p: &Path| Some((File::open(p).ok()?, fs::metadata(p).ok()?.len()));
    let (Some((mut a, n)), Some((mut b, m))) = (open(a), open(b)) else {
        return false;
    };
    let (mut x, mut y) = (vec![0; 1 << 16], vec![0; 1 << 16]);
    let mut left = n;
    while n == m && left > 0 {
        let take = left.min(1 << 16) as usize;
        if a.read_exact(&mut x[..take]).is_err() || b.read_exact(&mut y[..take]).is_err() {
            return false;
        }
        if x[..take] != y[..take] {
            return false;
        }
        left -= take as u64;
    }
    n == m
}

fn temporary(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".tmp");
    PathBuf::from(name)
}

/// What a mending that broke off may leave.
fn temporaries(path: &Path) -> Vec<PathBuf> {
    let copies = kept_copies(path).into_iter().map(|c| temporary(&c));
    std::iter::once(path.with_extension("tmp"))
        .chain(copies)
        .collect()
}

/// The sounds as they are once everything after `keep` samples is gone.
pub(crate) fn shortened(sounds: &[Sound], keep: u64) -> Vec<Sound> {
    let mut left = keep;
    sounds
        .iter()
        .map(|s| {
            let samples = s.samples.min(left);
            left -= samples;
            Sound {
                number: s.number,
                samples,
            }
        })
        .filter(|s| s.samples > 0)
        .collect()
}

/// Shortens the sound to `keep` samples: files behind it go, the one it falls
/// in is replaced by its beginning. Doing it twice does no harm.
pub(crate) fn cut(disk: &dyn Disk, dir: &Path, sounds: &[Sound], keep: u64) -> Result<Vec<Sound>> {
    let kept = shortened(sounds, keep);
    for sound in sounds {
        let path = dir.join(sound.name());
        let left = kept.iter().find(|k| k.number == sound.number);
        if left.is_none_or(|left| left.samples < sound.samples) {
            // What was there before it was mended holds what is cut off as well.
            for copy in kept_copies(&path) {
                match fs::remove_file(copy) {
                    Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e.into()),
                    _ => {}
                }
            }
        }
        let Some(left) = left else {
            match fs::remove_file(&path) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e.into()),
                _ => continue,
            }
        };
        if left.samples < sound.samples {
            let from = BufReader::new(File::open(&path)?);
            replace(disk, &path, &path.with_extension("tmp"), |to| {
                let mut to = io::BufWriter::new(to);
                opus_file::cut(from, left.samples, &mut to)?;
                Ok(to.flush()?)
            })?;
        }
    }
    sync_dir(Some(&dir.join(AUDIO)));
    Ok(kept)
}

/// A recorder is alive in the folder, or a recovery runs there.
pub fn in_use(dir: &Path) -> bool {
    matches!(Lock::take(dir), Err(Error::InUse))
}

/// Opens a session folder that no recorder is writing any more, in whatever
/// state it was left, and ends it there. All the sound is kept, also the part a
/// question was still open about. A finished session comes back as it is.
///
/// Fails with [`Error::InUse`] while a recorder is alive in the folder, and with
/// [`Error::Locked`] while another program holds a file of it.
pub fn recover(dir: &Path) -> Result<Session> {
    let _lock = Lock::take(dir)?;
    let Opened {
        session: before,
        sounds,
        ..
    } = open(dir)?;
    let audio = pieces(&sounds);
    let duration_ms = audio.last().map_or(0, |p| p.start_ms + p.duration_ms);
    let mut s = before.clone().unwrap_or_default();
    s.cut_at_sample = None;
    if before.is_none() {
        s.started_at = to_iso(first_written(dir, &sounds).unwrap_or(0));
    }
    s.duration_ms = duration_ms;
    s.audio = audio;
    s.confirm_from_ms = None;
    let open = s.open_gap.take();
    s.gaps
        .extend(open.and_then(|g| missed_in(dir, &sounds, duration_ms, &g)));
    s.gaps
        .iter_mut()
        .for_each(|g| g.at_ms = g.at_ms.min(duration_ms));
    // One at the very end stays: something was missed there as well.
    s.gaps.retain(|g| g.at_ms > 0);
    if s.state != State::Finished {
        s.state = State::Finished;
        s.finish_reason = Some(FinishReason::Recovered);
    }
    if s.version <= VERSION && before.as_ref() != Some(&s) {
        let json = serde_json::to_vec_pretty(&s).map_err(|e| Error::Io(e.into()))?;
        patiently(|| write(&Real, dir, &json))?;
    }
    Ok(s)
}

/// The break that was open in `session.json` when the recorder died: it had lived in it for a while,
/// or sound had come back and the file did not say so yet. How long that was is only known from when
/// the files were written, and it was a moment at the least. `None` for a pause or a sleep: in those
/// nothing is missed.
pub(crate) fn missed_in(
    dir: &Path,
    sounds: &[Sound],
    duration_ms: u64,
    open: &OpenGap,
) -> Option<Gap> {
    let behind = duration_ms.saturating_sub(open.at_ms);
    let until = if behind > 0 {
        last_written(dir, sounds)
    } else {
        written(dir, FILE)
    };
    let length = (until.zip(from_iso(&open.since))).map_or(0, |(t, s)| t - s - behind as i64);
    (!is_rest(&open.reason)).then(|| Gap {
        at_ms: open.at_ms.min(duration_ms),
        length_ms: length.max(1) as u64,
        reason: open.reason.clone(),
    })
}

/// When a file of the folder was last written to, in milliseconds since 1970.
pub(crate) fn written(dir: &Path, name: &str) -> Option<i64> {
    let changed = fs::metadata(dir.join(name)).ok()?.modified().ok()?;
    i64::try_from(changed.duration_since(UNIX_EPOCH).ok()?.as_millis()).ok()
}

/// When the first sound file was begun, from its age and length.
fn first_written(dir: &Path, sounds: &[Sound]) -> Option<i64> {
    let first = sounds.first()?;
    Some(written(dir, &first.name())? - (first.samples / PER_MS) as i64)
}

/// About when the last sound was recorded, for a folder that lost its account.
pub(crate) fn last_written(dir: &Path, sounds: &[Sound]) -> Option<i64> {
    // One that a recorder began and died in says nothing of it.
    written(dir, &sounds.iter().rfind(|s| s.samples > 0)?.name())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pieces_never_leave_a_hole() {
        let sounds: Vec<Sound> = (1..500)
            .map(|number| Sound {
                number,
                samples: 47 + u64::from(number) * 13 % 4801,
            })
            .collect();
        let list = pieces(&sounds);
        let mut at = 0;
        for p in &list {
            assert_eq!(p.start_ms, at);
            at += p.duration_ms;
        }
        assert_eq!(at, sounds.iter().map(|s| s.samples).sum::<u64>() / PER_MS);
        assert_eq!(list[41].file, "audio/0042.opus");
    }

    #[test]
    fn keeps_what_it_does_not_know() {
        let text = r#"{"version":1,"state":"dreaming","startedAt":"x","later":{"a":[1]},
            "gaps":[{"atMs":1,"lengthMs":2,"reason":"whale"}]}"#;
        let s: Session = serde_json::from_str(text).unwrap();
        assert_eq!(s.state, State::Unknown);
        assert_eq!(s.gaps[0].reason, Reason::Other("whale".into()));
        let back = serde_json::to_value(&s).unwrap();
        assert_eq!(back["later"]["a"][0], 1);
        assert_eq!(back["gaps"][0]["reason"], "whale");
    }

    #[test]
    fn a_reader_holding_the_file_never_costs_the_old_one() {
        let dir = tempfile::tempdir().unwrap();
        write(&Real, dir.path(), b"one").unwrap();
        let held = File::open(dir.path().join(FILE)).unwrap();
        // Rust shares deletion as Node does, so this works; a stricter program
        // makes it fail, and then the old file is still whole.
        let wrote = write(&Real, dir.path(), b"two");
        let now = fs::read(dir.path().join(FILE)).unwrap();
        assert_eq!(now, if wrote.is_ok() { b"two" } else { b"one" });
        drop(held);
        write(&Real, dir.path(), b"three").unwrap();
        assert_eq!(fs::read(dir.path().join(FILE)).unwrap(), b"three");
    }

    #[test]
    fn a_sound_file_whose_head_is_lost_is_heard_again() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join(AUDIO)).unwrap();
        let mut w = opus_file::OpusWriter::new(7, 5).unwrap();
        w.push(&vec![0.1; 48_000 * 10]).unwrap();
        w.finish().unwrap();
        let mut bytes = w.out;
        bytes[..200].fill(0);
        let path = dir.path().join(file_name(1));
        fs::write(&path, &bytes).unwrap();
        for _ in 0..2 {
            let opened = open(dir.path()).unwrap();
            let [sound] = opened.sounds.as_slice() else {
                panic!("{:?}", opened.sounds.len());
            };
            // Half a second is lost with the first page.
            assert_eq!(sound.samples, 48_000 * 10);
            assert_eq!(fs::read(path.with_extension(DAMAGED)).unwrap(), bytes);
            assert_eq!(opened.next, 2);
        }
        // One that holds nothing yet is not one to mend.
        let empty = opus_file::OpusWriter::new(8, 5).unwrap().out;
        fs::write(dir.path().join(file_name(2)), &empty).unwrap();
        let opened = open(dir.path()).unwrap();
        assert_eq!(opened.sounds.len(), 2);
        assert!(
            !dir.path()
                .join(file_name(2))
                .with_extension(DAMAGED)
                .exists()
        );
        assert_eq!(fs::read(dir.path().join(file_name(2))).unwrap(), empty);
    }

    /// A recording whose first 200 bytes are gone.
    fn headless(serial: u32, seconds: usize) -> Vec<u8> {
        let mut w = opus_file::OpusWriter::new(serial, 5).unwrap();
        w.push(&vec![0.1; 48_000 * seconds]).unwrap();
        w.finish().unwrap();
        let mut bytes = w.out;
        bytes[..200].fill(0);
        bytes
    }

    fn whole(serial: u32, seconds: usize) -> Vec<u8> {
        let mut w = opus_file::OpusWriter::new(serial, 5).unwrap();
        w.push(&vec![0.1; 48_000 * seconds]).unwrap();
        w.finish().unwrap();
        w.out
    }

    #[test]
    fn a_folder_opens_when_mending_fails() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join(AUDIO)).unwrap();
        let broken = headless(1, 4);
        fs::write(dir.path().join(file_name(1)), &broken).unwrap();
        fs::write(dir.path().join(file_name(2)), whole(2, 3)).unwrap();
        // Nothing can be written where the mended file goes first.
        let blocked = dir.path().join(file_name(1)).with_extension("tmp");
        fs::create_dir(&blocked).unwrap();
        let opened = open(dir.path()).unwrap();
        let heard: Vec<u64> = opened.sounds.iter().map(|s| s.samples).collect();
        assert_eq!(heard, [0, 48_000 * 3]);
        assert_eq!(fs::read(dir.path().join(file_name(1))).unwrap(), broken);
        let tmp = |p: &PathBuf| p.extension().is_some_and(|e| e == "tmp") && p.is_file();
        assert!(
            !fs::read_dir(dir.path().join(AUDIO))
                .unwrap()
                .any(|e| tmp(&e.unwrap().path()))
        );
        // Once it can, it is mended.
        fs::remove_dir(&blocked).unwrap();
        let heard: Vec<u64> = open(dir.path())
            .unwrap()
            .sounds
            .iter()
            .map(|s| s.samples)
            .collect();
        assert_eq!(heard, [48_000 * 4, 48_000 * 3]);
    }

    #[test]
    fn what_is_cut_off_goes_with_what_was_kept_of_it() {
        for keep in [48_000 * 2, 48_000 * 6] {
            let dir = tempfile::tempdir().unwrap();
            fs::create_dir(dir.path().join(AUDIO)).unwrap();
            fs::write(dir.path().join(file_name(1)), whole(1, 4)).unwrap();
            fs::write(dir.path().join(file_name(2)), headless(2, 5)).unwrap();
            let opened = open(dir.path()).unwrap();
            let copy = dir.path().join(file_name(2)).with_extension(DAMAGED);
            assert!(copy.exists());
            let kept = cut(&Real, dir.path(), &opened.sounds, keep).unwrap();
            assert_eq!(kept.iter().map(|s| s.samples).sum::<u64>(), keep);
            assert!(!copy.exists(), "{keep}");
        }
    }

    #[test]
    fn a_head_that_is_lost_again_keeps_its_bytes_again() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join(AUDIO)).unwrap();
        let path = dir.path().join(file_name(1));
        let first = headless(1, 4);
        fs::write(&path, &first).unwrap();
        open(dir.path()).unwrap();
        let mut again = fs::read(&path).unwrap();
        again[..120].fill(0xee);
        fs::write(&path, &again).unwrap();
        for _ in 0..2 {
            let opened = open(dir.path()).unwrap();
            assert_eq!(opened.sounds[0].samples, 48_000 * 4);
            assert_eq!(fs::read(path.with_extension(DAMAGED)).unwrap(), first);
            assert_eq!(fs::read(path.with_extension("damaged.2")).unwrap(), again);
            assert!(!path.with_extension("damaged.3").exists());
        }
    }
}
