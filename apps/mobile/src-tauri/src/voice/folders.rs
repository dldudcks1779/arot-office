//! The work folders: `voice/sessions/<name>/`. `packages/voice-note/src/doc/host.ts` says what is in
//! `note.json`, `notes.json` and `draft.json`.
//!
//! **This is the only place on phones that deletes recorded sound**, and [`Folders::remove`] has every
//! way to do it. None goes past a recorder or an engine that holds the folder.

use super::{failed, refused, write_whole};
use crate::error::MobileResult;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri_plugin_ieum_mobile::held::{self, Held, Refused, Who};
use tauri_plugin_ieum_mobile::recorder::is_session_id;

/// What the app writes. The rest belongs to the recorder and the engine.
const OURS: [&str; 3] = ["note.json", "notes.json", "draft.json"];
const READABLE: [&str; 6] = [
    "note.json",
    "notes.json",
    "draft.json",
    "session.json",
    "heard.json",
    "redo.json",
];
/// What goes with the sound once that is in a note file.
const OF_SOUND: [&str; 5] = [
    "audio",
    "sound16k.tmp",
    "session.json",
    "recorder.lock",
    "notes.json",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SoundFile {
    pub file: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub name: String,
    pub created_ms: u64,
    /// `note.json` as it is, or null when there is none.
    pub note: Option<String>,
    pub sound_bytes: u64,
    /// Every file in `audio`, as `audio/<name>`, with its size: a note looks for sound it could not read.
    pub sounds: Vec<SoundFile>,
    /// The length of a recording that ended as it should.
    pub finished_ms: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Remove {
    /// The person said so, or the note file has everything.
    Folder,
    /// The sound is in the note file, which was read back and compared. Text stays.
    Sound,
    /// The folder, unless it still holds sound.
    Text,
    Draft,
}

pub struct Folders {
    root: PathBuf,
}

impl Folders {
    /// `voice` is the folder `voice` in the app's data.
    pub fn new(voice: &Path) -> Self {
        Self {
            root: voice.join("sessions"),
        }
    }

    fn dir(&self, name: &str) -> MobileResult<PathBuf> {
        if is_session_id(name) {
            Ok(self.root.join(name))
        } else {
            Err(refused("mobile.voice.notAFolder"))
        }
    }

    fn file(&self, name: &str, file: &str, allowed: &[&str]) -> MobileResult<PathBuf> {
        if allowed.contains(&file) {
            Ok(self.dir(name)?.join(file))
        } else {
            Err(refused("mobile.voice.notAFile"))
        }
    }

    pub fn list(&self) -> MobileResult<Vec<Folder>> {
        let entries = match fs::read_dir(&self.root) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            other => other.map_err(failed)?,
        };
        let mut found = Vec::new();
        for entry in entries {
            let entry = entry.map_err(failed)?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if is_session_id(&name) && entry.file_type().map_err(failed)?.is_dir() {
                found.push(self.look(name, &entry.path())?);
            }
        }
        Ok(found)
    }

    fn look(&self, name: String, dir: &Path) -> MobileResult<Folder> {
        let meta = fs::metadata(dir).map_err(failed)?;
        // Not every file system remembers when a folder was made.
        let made = meta.created().or_else(|_| meta.modified()).ok();
        let created_ms = made
            .and_then(|at| at.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |since| since.as_millis() as u64);
        let session = text(&dir.join("session.json"))?;
        let finished_ms = session
            .and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok())
            .filter(|session| session["state"] == "finished")
            .and_then(|session| session["durationMs"].as_u64());
        let sounds = sound_files(dir)?;
        Ok(Folder {
            name,
            created_ms,
            note: text(&dir.join("note.json"))?,
            sound_bytes: sounds.iter().map(|sound| sound.size).sum(),
            sounds,
            finished_ms,
        })
    }

    /// `null` when there is none. One that cannot be read is an error, not a missing one.
    pub fn read(&self, name: &str, file: &str) -> MobileResult<Option<String>> {
        text(&self.file(name, file, &READABLE)?)
    }

    pub fn write(&self, name: &str, file: &str, text: &str) -> MobileResult<()> {
        let path = self.file(name, file, &OURS)?;
        fs::create_dir_all(self.dir(name)?).map_err(failed)?;
        write_whole(&path, text.as_bytes())
    }

    pub fn remove(&self, name: &str, what: Remove) -> MobileResult<()> {
        let dir = self.dir(name)?;
        if !dir.is_dir() {
            return Ok(());
        }
        match what {
            Remove::Draft => gone(fs::remove_file(dir.join("draft.json"))),
            Remove::Sound => {
                let _held = hold(&dir)?;
                self.remove_sound(&dir)
            }
            Remove::Text if sound_bytes(&dir)? > 0 => Ok(()),
            Remove::Text | Remove::Folder => {
                let held = hold(&dir)?;
                self.remove_all(&dir, held)
            }
        }
    }

    fn remove_sound(&self, dir: &Path) -> MobileResult<()> {
        for file in OF_SOUND {
            remove_any(&dir.join(file))?;
        }
        Ok(())
    }

    /// `note.json` says what is happening and goes last, so that half a folder never comes back as a
    /// recording.
    fn remove_all(&self, dir: &Path, held: Held) -> MobileResult<()> {
        let path = dir.join("note.json");
        let mut note = text(&path)?
            .and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok())
            .filter(serde_json::Value::is_object)
            .unwrap_or_else(|| serde_json::json!({}));
        note["gone"] = true.into();
        write_whole(&path, note.to_string().as_bytes())?;
        for entry in fs::read_dir(dir).map_err(failed)? {
            let entry = entry.map_err(failed)?;
            if entry.file_name() != "note.json" {
                remove_any(&entry.path())?;
            }
        }
        drop(held);
        gone(fs::remove_dir_all(dir))
    }

    /// Goes on with the deletions that a crash cut short.
    pub fn tidy(&self) {
        for folder in self.list().unwrap_or_default() {
            let Ok(dir) = self.dir(&folder.name) else {
                continue;
            };
            let note = folder
                .note
                .and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok())
                .unwrap_or_default();
            let Ok(held) = hold(&dir) else { continue };
            if note["gone"] == true {
                let _ = self.remove_all(&dir, held);
            } else if note["kind"] == "transcribe" {
                // It became one only after its sound was found in the note file.
                let _ = self.remove_sound(&dir);
            }
        }
    }
}

fn text(path: &Path) -> MobileResult<Option<String>> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(failed(e)),
    }
}

fn gone(result: io::Result<()>) -> MobileResult<()> {
    match result {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(failed(e)),
        _ => Ok(()),
    }
}

fn remove_any(path: &Path) -> MobileResult<()> {
    if path.is_dir() {
        gone(fs::remove_dir_all(path))
    } else {
        gone(fs::remove_file(path))
    }
}

/// How much room the sound takes.
fn sound_bytes(dir: &Path) -> MobileResult<u64> {
    Ok(sound_files(dir)?.iter().map(|sound| sound.size).sum())
}

fn sound_files(dir: &Path) -> MobileResult<Vec<SoundFile>> {
    let entries = match fs::read_dir(dir.join("audio")) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        other => other.map_err(failed)?,
    };
    let mut found = Vec::new();
    for entry in entries {
        let entry = entry.map_err(failed)?;
        let size = entry.metadata().map_err(failed)?.len();
        let file = format!("audio/{}", entry.file_name().to_string_lossy());
        found.push(SoundFile { file, size });
    }
    found.sort_by(|a, b| a.file.cmp(&b.file));
    Ok(found)
}

/// Keeps the recorder and the engine out, or says that one of them is at work here.
fn hold(dir: &Path) -> MobileResult<Held> {
    held::hold(dir, &[Who::Recorder, Who::Engine]).map_err(|e| match e {
        Refused::InUse => refused("mobile.voice.inUse"),
        Refused::Disk(e) => failed(e),
    })
}
