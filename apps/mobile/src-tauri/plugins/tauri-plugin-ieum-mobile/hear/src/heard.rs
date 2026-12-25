//! `heard.json` and `redo.json`: what the engine heard, one JSON value per line.
//! `packages/voice-note/src/merge/heard.ts` reads it and says what each record
//! means. The file only ever grows, so nothing that was heard is lost when the
//! phone ends the app; here it is read only to know where to go on.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::Trouble;
use crate::models;
use crate::pieces::Piece;

/// One voice speaking. The number means nothing outside this one result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stretch {
    pub voice: i32,
    pub start_ms: u64,
    pub end_ms: u64,
}

/// Two pieces may be this far apart when the decoder and the note round differently.
const ROUNDING_MS: f64 = 50.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Progress {
    /// There is a first record.
    pub begun: bool,
    pub voices: bool,
    /// It is known which voices are one person.
    pub alike: bool,
    /// Everything before this has been heard.
    pub next_ms: u64,
}

impl Progress {
    /// By the rules of `addRecord` in `heard.ts`: what does not fit changes nothing.
    fn add(&mut self, line: &str) {
        let Ok(record) = serde_json::from_str::<Value>(line) else {
            return;
        };
        let time = |key: &str| record[key].as_f64().filter(|ms| *ms >= 0.0);
        match record["kind"].as_str() {
            Some("start") if !self.begun => {
                let named = record["run"].as_str().is_some_and(|run| !run.is_empty());
                let (true, Some(from)) = (record["version"] == 1 && named, time("fromMs")) else {
                    return;
                };
                if record["models"].is_object() {
                    *self = Self {
                        begun: true,
                        next_ms: from.round() as u64,
                        ..Self::default()
                    };
                }
            }
            Some("voices") if self.begun => self.voices |= record["stretches"].is_array(),
            Some("alike") if self.voices => self.alike |= record["groups"].is_array(),
            Some("piece") if self.begun && record["words"].is_array() => {
                let (Some(start), Some(end)) = (time("startMs"), time("endMs")) else {
                    return;
                };
                let next = self.next_ms as f64;
                if (start - next).abs() <= ROUNDING_MS && end > next {
                    self.next_ms = end.round() as u64;
                }
            }
            _ => {}
        }
    }
}

/// Says that a note is being written down, for as long as it lives. The app's process looks at it
/// (`src/held.rs`) before it deletes anything there. The empty file stays. On an iPhone there is no
/// other process, and the system may end an app that it suspends with a lock on a file: there the app
/// asks `ieum_hear_now`.
pub struct Hold(#[allow(dead_code)] Option<File>);

/// The name of the file in the note's folder.
pub const HOLD: &str = "hearing.lock";

impl Hold {
    pub fn on(session: &Path) -> io::Result<Self> {
        if cfg!(target_os = "ios") {
            return Ok(Self(None));
        }
        let file = File::create(session.join(HOLD))?;
        file.lock()?;
        Ok(Self(Some(file)))
    }
}

pub struct HeardFile {
    file: File,
    pub progress: Progress,
    /// Who speaks when, once that is known.
    pub stretches: Option<Vec<Stretch>>,
}

/// The stretches in a record `voices`, or in what `note.json` has under that name. A note whose text
/// is saved keeps only that (`FolderNote.voices` in `packages/voice-note/src/doc/host.ts`).
fn stretches_of(record: &Value) -> Option<Vec<Stretch>> {
    let mut stretches = Vec::<Stretch>::deserialize(&record["stretches"]).ok()?;
    stretches.retain(|s| s.start_ms < s.end_ms);
    Some(stretches)
}

/// The voices of a note whose text is saved.
pub fn kept_voices(session: &Path) -> Option<Vec<Stretch>> {
    let note = fs::read(session.join("note.json")).ok()?;
    stretches_of(&serde_json::from_slice::<Value>(&note).ok()?["voices"])
}

impl HeardFile {
    /// Opens the file, or begins one. An earlier run is gone on with.
    pub fn open(path: &Path) -> Result<Self, Trouble> {
        let opened = || -> io::Result<Self> {
            let mut file = OpenOptions::new()
                .read(true)
                .append(true)
                .create(true)
                .open(path)?;
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes)?;
            let mut heard = Self {
                file,
                progress: Progress::default(),
                stretches: None,
            };
            for line in bytes.split(|b| *b == b'\n') {
                heard.took(&String::from_utf8_lossy(line));
            }
            Ok(heard)
        };
        opened().map_err(|_| Trouble::Disk)
    }

    fn took(&mut self, line: &str) {
        let had = self.progress.voices;
        self.progress.add(line);
        if self.progress.voices && !had {
            self.stretches = serde_json::from_str(line)
                .ok()
                .as_ref()
                .and_then(stretches_of);
        }
    }

    /// The line break in front keeps a torn line from swallowing the one that follows it.
    fn add(&mut self, record: &Value) -> Result<(), Trouble> {
        let line = record.to_string();
        let written = self.file.write_all(format!("\n{line}\n").as_bytes());
        written
            .and_then(|()| self.file.sync_data())
            .map_err(|_| Trouble::Disk)?;
        self.took(&line);
        Ok(())
    }

    pub fn start(&mut self, run: &str, from_ms: u64) -> Result<(), Trouble> {
        self.add(&json!({
            "kind": "start", "version": 1, "run": run, "fromMs": from_ms, "models": models::names(),
        }))
    }

    pub fn voices(&mut self, stretches: &[Stretch]) -> Result<(), Trouble> {
        self.add(&json!({ "kind": "voices", "stretches": stretches }))
    }

    /// Voices that are one person, in groups. Empty: no two are.
    pub fn alike(&mut self, groups: &[Vec<i32>]) -> Result<(), Trouble> {
        self.add(&json!({ "kind": "alike", "groups": groups }))
    }

    pub fn piece(&mut self, piece: &Piece) -> Result<(), Trouble> {
        let mut record = json!(piece);
        record["kind"] = "piece".into();
        self.add(&record)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn piece(start_ms: u64, end_ms: u64) -> Piece {
        Piece {
            start_ms,
            end_ms,
            text: "말".into(),
            words: vec![],
        }
    }

    #[test]
    fn whoever_opens_it_again_knows_where_to_go_on() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("heard.json");
        let mut file = HeardFile::open(&path).unwrap();
        assert_eq!(file.progress, Progress::default());
        file.start("a1", 2_000).unwrap();
        file.voices(&[Stretch {
            voice: 1,
            start_ms: 0,
            end_ms: 9,
        }])
        .unwrap();
        file.piece(&piece(2_000, 30_000)).unwrap();
        drop(file);

        // The phone died in the middle of a letter.
        let whole = fs::read(&path).unwrap();
        fs::write(
            &path,
            [&whole[..], b"\n{\"kind\":\"piece\",\"text\":\"\xeb\xa7"].concat(),
        )
        .unwrap();
        let mut file = HeardFile::open(&path).unwrap();
        assert_eq!(
            file.progress,
            Progress {
                begun: true,
                voices: true,
                alike: false,
                next_ms: 30_000
            }
        );
        assert_eq!(file.stretches.as_ref().map(Vec::len), Some(1));
        file.alike(&[vec![1, 2]]).unwrap();
        assert!(file.progress.alike);
        file.piece(&piece(30_000, 60_000)).unwrap();
        // One that leaves a hole, and one that was there already.
        file.piece(&piece(70_000, 80_000)).unwrap();
        file.piece(&piece(2_000, 30_000)).unwrap();
        assert_eq!(HeardFile::open(&path).unwrap().progress.next_ms, 60_000);
    }
}
