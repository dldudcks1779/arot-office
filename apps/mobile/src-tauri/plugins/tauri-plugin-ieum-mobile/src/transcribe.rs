//! Writing voice notes down on the phone, as the web side sees it.
//!
//! The work is done in `hear/` (Rust): on Android in a process of its own that goes on behind a
//! notification (`VoiceHearService`), on an iPhone in the app, which rests while it is not in front.
//! Notes wait in one line for the whole app. What is heard goes into the note's folder as it comes,
//! `heard.json` or `redo.json`, and the web side reads it from there ([`read_heard`]). A note that
//! was not finished goes on where it was when it is asked for again.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::fmt;
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::held::{self, Refused, Who};
use crate::recorder::is_session_id;

/// One file of a note's sound, or a part of one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HearSound {
    /// Where it lies in the app's data, like `voice/sessions/<id>/audio/0001.opus`.
    pub file: String,
    /// Where it begins in the note.
    pub start_ms: u64,
    pub duration_ms: u64,
    /// The first of its bytes and how many there are, when it lies inside a note file.
    #[serde(default)]
    pub at: Option<u64>,
    #[serde(default)]
    pub length: Option<u64>,
    /// 16 kHz mono 16-bit numbers (`sound16k.tmp`). Otherwise a sound file.
    #[serde(default)]
    pub raw: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HearNote {
    pub session: String,
    /// Into `redo.json` instead of `heard.json`.
    #[serde(default)]
    pub redo: bool,
    /// Random (`newId()`). It names this result in the ids made from it.
    pub run: String,
    pub sounds: Vec<HearSound>,
    pub duration_ms: u64,
    /// The times at which the recording was interrupted.
    #[serde(default)]
    pub gaps: Vec<u64>,
    /// `auto`, or a language code. One the model does not know is `auto`.
    pub language: String,
    /// Where the words begin. A file that is there already is gone on with instead: after more was
    /// recorded, or to hear everything anew, drop it first ([`drop_heard`]).
    #[serde(default)]
    pub from_ms: u64,
    /// Whether to find out which voices are one person.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alike: Option<HearAlike>,
}

/// The engine takes the voices from `heard.json`, or from the `voices` of `note.json` when the text
/// is saved: those of a long note are too much to be handed from one process to another.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HearAlike {
    /// Before the words.
    First,
    /// That and nothing else. Nobody waits for it, so it ends with `done` also when it fails.
    Only,
}

/// Leave to fetch the models that are missing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchModels {
    /// Wait for a connection that is not paid by the amount.
    pub wifi_only: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HearStep {
    Voices,
    Words,
    /// Two voices are compared.
    Alike,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HearingNow {
    pub session: String,
    pub redo: bool,
    pub step: HearStep,
    /// How far this step has come.
    pub at_ms: u64,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HearWaiting {
    pub session: String,
    pub redo: bool,
}

/// How a note ended. `session` is null when only the models were asked for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HearEnded {
    pub session: Option<String>,
    pub redo: bool,
    /// `done`; `stopped` by a person; `hot`, `memory`, `time` (Android's six hours a day);
    /// `no-model`, `model`, `engine`, `sound`, `disk`; `died` with its process; and for the models
    /// `no-wifi`, `no-network`, `damaged`.
    pub why: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct HearModels {
    /// All of them are there.
    pub ready: bool,
    /// What they take in all, and how much of it is there, also in part.
    pub bytes: u64,
    pub have: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HearFetch {
    pub bytes: u64,
    pub have: u64,
    /// `wifi` or `network` while it waits for one.
    pub waiting: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HearingState {
    /// `false`: notes cannot be written down on this phone, and nothing else here means anything.
    pub available: bool,
    pub current: Option<HearingNow>,
    pub waiting: Vec<HearWaiting>,
    /// It stands still for a recording, or because the app is not in front.
    pub resting: bool,
    pub models: HearModels,
    pub fetch: Option<HearFetch>,
    /// What has ended since the last question, oldest first. Asking takes it.
    pub ended: Vec<HearEnded>,
}

/// Why something did not happen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HearRefusal {
    NotAvailable,
    /// Android starts it only while the app is in front.
    NotInFront,
    /// Android's six hours for today are used up.
    Time,
    /// The note is being written down.
    InUse,
    /// The models are not there, and fetching them was not allowed.
    NoModel,
    Damaged,
    Disk,
    Failed,
}

impl HearRefusal {
    const ALL: [(&'static str, Self); 7] = [
        ("not-available", Self::NotAvailable),
        ("not-in-front", Self::NotInFront),
        ("time", Self::Time),
        ("in-use", Self::InUse),
        ("no-model", Self::NoModel),
        ("damaged", Self::Damaged),
        ("disk", Self::Disk),
    ];

    /// Finds the word in what a native plugin call was rejected with.
    pub fn from_message(message: &str) -> Self {
        let found = (Self::ALL.iter()).find(|(word, _)| message.trim_end().ends_with(word));
        found.map_or(Self::Failed, |(_, refusal)| *refusal)
    }
}

impl fmt::Display for HearRefusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let found = Self::ALL.iter().find(|(_, refusal)| refusal == self);
        f.write_str(found.map_or("failed", |(word, _)| word))
    }
}

impl std::error::Error for HearRefusal {}

/// Calls may take as long as a person needs to answer the system's question about notifications.
pub trait NativeHearingBridge: Send + Sync {
    fn state(&self) -> Result<HearingState, HearRefusal>;
    /// Puts a note into the line. Without one it only fetches the models.
    fn hear(
        &self,
        note: Option<&HearNote>,
        fetch: Option<FetchModels>,
        app_language: Option<&str>,
    ) -> Result<(), HearRefusal>;
    /// Ends one note, or everything, fetching included.
    fn stop(&self, session: Option<&str>) -> Result<(), HearRefusal>;
    fn remove_models(&self) -> Result<(), HearRefusal>;
}

/// Where notes cannot be written down, and in tests: answers with the state it is given and remembers
/// what was asked.
#[derive(Default)]
pub struct HostHearingBridge {
    pub state: Mutex<HearingState>,
    pub asked: Mutex<Vec<Value>>,
}

impl HostHearingBridge {
    fn ask(&self, what: Value) -> Result<(), HearRefusal> {
        if !self.state.lock().unwrap().available {
            return Err(HearRefusal::NotAvailable);
        }
        self.asked.lock().unwrap().push(what);
        Ok(())
    }
}

impl NativeHearingBridge for HostHearingBridge {
    fn state(&self) -> Result<HearingState, HearRefusal> {
        Ok(self.state.lock().unwrap().clone())
    }

    fn hear(
        &self,
        note: Option<&HearNote>,
        fetch: Option<FetchModels>,
        _: Option<&str>,
    ) -> Result<(), HearRefusal> {
        self.ask(json!({ "hear": note, "fetch": fetch }))
    }

    fn stop(&self, session: Option<&str>) -> Result<(), HearRefusal> {
        self.ask(json!({ "stop": session }))
    }

    fn remove_models(&self) -> Result<(), HearRefusal> {
        self.ask(json!("remove"))
    }
}

fn heard_file(data: &Path, session: &str, redo: bool) -> Result<PathBuf, HearRefusal> {
    if !is_session_id(session) {
        return Err(HearRefusal::Damaged);
    }
    let name = if redo { "redo.json" } else { "heard.json" };
    Ok(data.join("voice/sessions").join(session).join(name))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HeardText {
    /// Whole lines for `parseHeard`, or `addRecord` line by line.
    pub text: String,
    /// `from` for the next question.
    pub next: u64,
    /// The file is not the one that was read before: `text` is all of the new one.
    pub anew: bool,
}

/// What has been written into `heard.json` (or `redo.json`) since `from`, a byte that an earlier
/// answer named. No file is nothing heard. `data` is the app's data folder.
pub fn read_heard(
    data: &Path,
    session: &str,
    redo: bool,
    from: u64,
) -> Result<HeardText, HearRefusal> {
    let path = heard_file(data, session, redo)?;
    let read = || -> io::Result<(Vec<u8>, u64)> {
        let mut file = File::open(&path)?;
        let from = if from > file.metadata()?.len() {
            0
        } else {
            from
        };
        file.seek(SeekFrom::Start(from))?;
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        Ok((bytes, from))
    };
    let (mut bytes, begun) = match read() {
        Ok(read) => read,
        Err(e) if e.kind() == io::ErrorKind::NotFound => (Vec::new(), 0),
        Err(_) => return Err(HearRefusal::Disk),
    };
    // A line that is being written is read when it is whole.
    bytes.truncate(
        bytes
            .iter()
            .rposition(|b| *b == b'\n')
            .map_or(0, |at| at + 1),
    );
    Ok(HeardText {
        text: String::from_utf8_lossy(&bytes).into_owned(),
        next: begun + bytes.len() as u64,
        anew: begun < from,
    })
}

/// Throws away what was heard, so that the note can be heard anew. Refused as `in-use` until the
/// engine has let go of the note: it would go on writing into a file that is gone.
pub fn drop_heard(data: &Path, session: &str, redo: bool) -> Result<(), HearRefusal> {
    let file = heard_file(data, session, redo)?;
    let folder = file.parent().ok_or(HearRefusal::Damaged)?;
    let _held = held::hold(folder, &[Who::Engine]).map_err(|e| match e {
        Refused::InUse => HearRefusal::InUse,
        Refused::Disk(_) => HearRefusal::Disk,
    })?;
    match fs::remove_file(file) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(HearRefusal::Disk),
        _ => Ok(()),
    }
}

/// `redo.json` takes the place of `heard.json`: the text heard again is the note's now, and its
/// voices are compared later like those of any result. Refused as `in-use` while the engine holds
/// the note, and as `disk` when there is no `redo.json`: the app tries again at the next opening.
pub fn adopt_redo(data: &Path, session: &str) -> Result<(), HearRefusal> {
    let redo = heard_file(data, session, true)?;
    let heard = heard_file(data, session, false)?;
    let folder = redo.parent().ok_or(HearRefusal::Damaged)?;
    let _held = held::hold(folder, &[Who::Engine]).map_err(|e| match e {
        Refused::InUse => HearRefusal::InUse,
        Refused::Disk(_) => HearRefusal::Disk,
    })?;
    // One step, which replaces what was there: never a note without either.
    fs::rename(redo, heard).map_err(|_| HearRefusal::Disk)
}
