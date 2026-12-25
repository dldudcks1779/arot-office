//! The voice note recorder, as the web side sees it.
//!
//! On Android it runs in a process of its own (`android/…/voice`), and the app only attaches to it. On
//! an iPhone it is part of the app (`ios/Voice`), and ends with it.
//! What a recording does is decided in `ieum-voice-core`; its names are used here as they are:
//! `status` is the core's `Status`, and `news` holds its `Notice`s and its last line `finished`.
//! None of it carries sound or a path. A recording is known by the id of its session folder,
//! `voice/sessions/<id>` in the app's data.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::fmt;
use std::sync::Mutex;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Microphone {
    pub id: String,
    pub name: String,
}

/// Whether the app may use the microphone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum MicrophonePermission {
    Granted,
    /// Beginning a recording asks for it.
    #[default]
    #[serde(alias = "prompt-with-rationale")]
    Prompt,
    Denied,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RecorderState {
    /// `false`: this build or this device cannot record, and nothing else here means anything.
    pub available: bool,
    /// The recording that runs now, whoever began it.
    pub session: Option<String>,
    pub status: Option<Value>,
    /// A recording that stopped without being finished, because the system ended the app. Its sound
    /// is safe. Go on with `begin { resume: true }`, or end it with `recover`.
    pub interrupted: Option<String>,
    /// What was told since the last question, oldest first. Asking takes it.
    pub news: Vec<Value>,
    pub permission: MicrophonePermission,
    /// Best first: the first one is used unless another is asked for.
    pub microphones: Vec<Microphone>,
    /// The loudness while `meter` measures it, 0 to 1.
    pub level: Option<f64>,
    /// Less free space than three hours of recording take.
    pub low_space: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BeginRecording {
    pub session: String,
    /// `None` uses the best one there is.
    #[serde(default)]
    pub microphone: Option<String>,
    /// The app's language, for the notifications.
    #[serde(default)]
    pub language: Option<String>,
    /// Go on in an interrupted recording.
    #[serde(default)]
    pub resume: bool,
}

/// What a person can ask of a running recording. The core knows more events; those are for the
/// system's side only.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum RecorderRequest {
    Pause,
    Resume,
    /// Another microphone in the place of one that gives no sound.
    Pick {
        device: String,
    },
    Finish,
    /// The answers to the notice `ask-after-break`, with the time it named.
    KeepRecording {
        confirm_from_ms: u64,
    },
    DiscardAndFinish {
        confirm_from_ms: u64,
    },
}

impl RecorderRequest {
    /// The core's event.
    pub fn event(self) -> Value {
        match self {
            Self::Pause => json!({ "type": "pause" }),
            Self::Resume => json!({ "type": "resume" }),
            Self::Pick { device } => json!({ "type": "pick", "device": device }),
            Self::Finish => json!({ "type": "finish", "reason": "person" }),
            Self::KeepRecording { confirm_from_ms } => {
                json!({ "type": "keep-recording", "confirmFromMs": confirm_from_ms })
            }
            Self::DiscardAndFinish { confirm_from_ms } => {
                json!({ "type": "discard-and-finish", "confirmFromMs": confirm_from_ms })
            }
        }
    }
}

/// Why something did not happen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RecorderRefusal {
    NotAvailable,
    /// The person did not allow the microphone.
    NotAllowed,
    /// The system starts a recording only while the app is in front.
    NotInFront,
    /// Another recording runs, or this one does already.
    InUse,
    /// The recording is finished and cannot be continued.
    Closed,
    Locked,
    Disk,
    Damaged,
    NotRecording,
    Failed,
}

impl RecorderRefusal {
    const ALL: [(&'static str, Self); 9] = [
        ("not-available", Self::NotAvailable),
        ("not-allowed", Self::NotAllowed),
        ("not-in-front", Self::NotInFront),
        ("not-recording", Self::NotRecording),
        ("in-use", Self::InUse),
        ("closed", Self::Closed),
        ("locked", Self::Locked),
        ("disk", Self::Disk),
        ("damaged", Self::Damaged),
    ];

    /// Finds the word in what a native plugin call was rejected with.
    pub fn from_message(message: &str) -> Self {
        let found = Self::ALL.iter().find(|(word, _)| message.contains(word));
        found.map_or(Self::Failed, |(_, refusal)| *refusal)
    }

    pub fn word(self) -> &'static str {
        let found = Self::ALL.iter().find(|(_, refusal)| *refusal == self);
        found.map_or("failed", |(word, _)| word)
    }
}

impl fmt::Display for RecorderRefusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.word())
    }
}

impl std::error::Error for RecorderRefusal {}

/// A folder name and nothing else: it becomes part of a path.
pub fn is_session_id(id: &str) -> bool {
    (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// Every call may take as long as a person needs to answer the system's permission question.
pub trait NativeRecorderBridge: Send + Sync {
    fn state(&self) -> Result<RecorderState, RecorderRefusal>;
    fn begin(&self, what: &BeginRecording) -> Result<(), RecorderRefusal>;
    fn send(&self, request: RecorderRequest) -> Result<(), RecorderRefusal>;
    /// Ends a recording nobody writes any more and returns its `session.json`.
    fn recover(&self, session: &str) -> Result<Value, RecorderRefusal>;
    /// Measures the loudness for the start screen, as long as that is on screen.
    fn meter(&self, on: bool, microphone: Option<&str>) -> Result<(), RecorderRefusal>;
    /// The app's page in the system settings.
    fn open_settings(&self) -> Result<(), RecorderRefusal>;
}

/// Where there is no recorder, and in tests: answers with the state it is given and remembers what
/// was asked.
#[derive(Default)]
pub struct HostRecorderBridge {
    pub state: Mutex<RecorderState>,
    pub asked: Mutex<Vec<String>>,
}

impl HostRecorderBridge {
    fn ask(&self, what: String) -> Result<(), RecorderRefusal> {
        if !self.state.lock().unwrap().available {
            return Err(RecorderRefusal::NotAvailable);
        }
        self.asked.lock().unwrap().push(what);
        Ok(())
    }
}

impl NativeRecorderBridge for HostRecorderBridge {
    fn state(&self) -> Result<RecorderState, RecorderRefusal> {
        Ok(self.state.lock().unwrap().clone())
    }

    fn begin(&self, what: &BeginRecording) -> Result<(), RecorderRefusal> {
        self.ask(format!("begin {} {}", what.session, what.resume))
    }

    fn send(&self, request: RecorderRequest) -> Result<(), RecorderRefusal> {
        self.ask(request.event().to_string())
    }

    fn recover(&self, session: &str) -> Result<Value, RecorderRefusal> {
        self.ask(format!("recover {session}")).map(|()| json!({}))
    }

    fn meter(&self, on: bool, _: Option<&str>) -> Result<(), RecorderRefusal> {
        self.ask(format!("meter {on}"))
    }

    fn open_settings(&self) -> Result<(), RecorderRefusal> {
        self.ask("settings".into())
    }
}
