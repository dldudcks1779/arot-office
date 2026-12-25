//! What a running recorder and an app say to each other.
//!
//! A named pipe on Windows, a socket in a private folder elsewhere; never a
//! network port. Only the user who records can open it, and its name, which
//! nobody can guess, is in `recorder.json` (see [`crate::home`]). Any number of
//! apps may be attached, and come and go: the recording does not depend on them.
//!
//! Every message is one line of JSON in UTF-8 with its kind in `type`. This is
//! version 1. Later versions only add kinds and keys; who does not know a key
//! passes over it, and a command the recorder does not know is refused.
//!
//! # What an app says
//!
//! First of all, which recording it means:
//!
//! ```json
//! {"type":"attach","session":"0f4c…"}
//! ```
//!
//! Another recording than the one this recorder writes, or a path in the place
//! of a name, is refused and the line is closed; so is one on which nobody has
//! attached within five seconds. After that, in any order:
//!
//! | `type` | |
//! |---|---|
//! | `pause`, `resume` | `resume` also answers the question after a long sleep, and asks for the microphone again at once |
//! | `pick` | the person wants the microphone of this `device` in the place of one that gives no sound; what comes of it is in the `status` |
//! | `begin` | opens the microphone of a new recording, once: see below |
//! | `finish` | ends the recording and keeps all of it |
//! | `keep-recording`, `discard-and-finish` | the answers to `ask-after-break`, with its `confirmFromMs` |
//! | `leave` | the app is about to end on purpose, and is not to be started again |
//! | `system-is-ending` | the computer is said to shut down, or the person to log out: an app that is gone soon after is started again only after a minute |
//!
//! Each may carry an `id`, a number of the app's choice, and a `session`, which
//! then has to be the right one.
//!
//! # What the recorder says
//!
//! ```json
//! {"type":"attached","protocol":1,"session":"0f4c…","pid":4711,"microphone":null,"begun":true,"at":1797744600123,"status":{…}}
//! {"type":"status","at":1797744600223,"status":{…}}
//! {"type":"notice","notice":{"type":"switched","device":{"id":"…","name":"…"}}}
//! {"type":"done","id":7,"at":1797744600301}
//! {"type":"refused","id":8,"why":"out-of-date"}
//! {"type":"finished","reason":"person","complete":true}
//! ```
//!
//! `microphone` is the one the person chose, `null` for the system's own choice.
//!
//! `status` comes ten times a second. It is the core's
//! [`Status`](ieum_voice_core::recorder::Status) with
//! `"power":{"awake":…,"battery":…,"screenKeptOn":…}` added. Its `notices` hold everything
//! the person was told that is still true, so an app that comes later knows as
//! much as one that was there. A `notice` comes once, when it becomes true.
//!
//! `done` means that the command was taken; what came of it is in the next
//! `status`. `at` is the wall clock when it was said, and may be much earlier than
//! when it is read: an app can stand still for a night. `why` is `wrong-session`, `unknown`, `finished` (the recording has
//! ended) or `out-of-date` (the question was answered or is another one by now).
//!
//! # How a new recording begins
//!
//! Its recorder does not open the microphone by itself. `attached` says
//! `"begun":false` and has no `status`. The app that started it answers with
//! `begin`, and then comes
//!
//! ```json
//! {"type":"begun","id":1,"at":1797744600123,"status":{…}}
//! ```
//!
//! or a refusal whose `why` is `io`, `in-use` or `closed`, and the program ends.
//! So an app that gives up before it has said `begin` can say that nothing is
//! recorded, and one that has said it must not say so. Any other command is
//! refused. The recorder goes away without a trace when nobody is attached any
//! more, when the app's process ends, or after thirty seconds.
//!
//! After `finished` the line is closed and the program ends. A line that closes
//! without it means that the recorder died.

use std::collections::{HashMap, VecDeque};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::clock::now;
use crate::os::{Connection, Listener};

pub const PROTOCOL: u32 = 1;
/// No command comes near this.
const LONGEST: u64 = 1 << 14;
/// An app that has not read this many lines reads no more.
const MOST_WAITING: usize = 512;
const MOST_APPS: usize = 32;
/// How long a line may be open without anybody attaching on it.
const ATTACH_WITHIN: Duration = Duration::from_secs(5);
/// How long the end waits for the apps to read the last words.
const LAST_WORDS: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    tag = "type"
)]
pub enum Ask {
    Begin,
    Pause,
    Resume,
    Pick {
        device: String,
    },
    Finish,
    KeepRecording {
        confirm_from_ms: u64,
    },
    DiscardAndFinish {
        confirm_from_ms: u64,
    },
    Leave,
    SystemIsEnding,
    #[cfg(feature = "test-input")]
    Test(crate::test_input::Change),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Why {
    WrongSession,
    Unknown,
    Finished,
    OutOfDate,
    /// Why a recording could not begin.
    Io,
    InUse,
    Closed,
}

pub enum News {
    /// An app attached. It waits for [`Server::welcome`].
    Came {
        client: u64,
        pid: Option<u32>,
    },
    Asked {
        client: u64,
        id: Option<u64>,
        ask: Ask,
    },
    Left,
}

type Tell = Arc<dyn Fn(News) + Send + Sync>;

/// What waits to be sent to one app. The loop never waits for an app.
#[derive(Default)]
struct Outbox {
    waiting: Mutex<Waiting>,
    more: Condvar,
}

#[derive(Default)]
struct Waiting {
    lines: VecDeque<Arc<str>>,
    /// Only the newest one is worth sending.
    status: Option<Arc<str>>,
    attached: bool,
    /// It said which recording it means.
    known: bool,
    /// Nothing comes after what is there.
    closing: bool,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

fn line(value: &Value) -> Arc<str> {
    format!("{value}\n").into()
}

impl Outbox {
    fn put(&self, line: Arc<str>) {
        let mut w = lock(&self.waiting);
        if !w.closing {
            w.lines.push_back(line);
            if w.lines.len() > MOST_WAITING {
                w.lines.clear();
                w.closing = true;
            }
        }
        self.more.notify_all();
    }

    fn close(&self) {
        lock(&self.waiting).closing = true;
        self.more.notify_all();
    }

    /// `None` at the end.
    fn next(&self) -> Option<Arc<str>> {
        let mut w = lock(&self.waiting);
        loop {
            if let Some(line) = w.lines.pop_front() {
                return Some(line);
            }
            if w.closing {
                return None;
            }
            if let Some(status) = w.status.take() {
                return Some(status);
            }
            w = self.more.wait(w).unwrap_or_else(PoisonError::into_inner);
        }
    }
}

type Clients = Arc<Mutex<HashMap<u64, Arc<Outbox>>>>;

pub struct Server {
    pub address: String,
    leaves_behind: Option<PathBuf>,
    session: String,
    clients: Clients,
    /// Told by every writer that has sent its last word.
    written: Receiver<u64>,
}

impl Server {
    pub fn start(session: &str, tell: Tell) -> io::Result<Self> {
        let mut listener = Listener::new()?;
        let (writing, written) = channel();
        let server = Server {
            address: listener.address().to_owned(),
            leaves_behind: listener.leaves_behind(),
            session: session.to_owned(),
            clients: Clients::default(),
            written,
        };
        let door = Door {
            session: session.into(),
            clients: Arc::clone(&server.clients),
            tell,
            writing,
        };
        std::thread::Builder::new().spawn(move || {
            for client in 1..=u64::MAX {
                match listener.accept() {
                    Ok(connection) => door.let_in(client, connection),
                    // Too many open files, or one that left while it came.
                    Err(_) => std::thread::sleep(Duration::from_millis(200)),
                }
            }
        })?;
        Ok(server)
    }

    fn to(&self, client: u64, value: &Value) {
        if let Some(outbox) = lock(&self.clients).get(&client) {
            outbox.put(line(value));
        }
    }

    /// From here on the app hears everything.
    ///
    /// `status`: `None` while the recording waits for its beginning.
    pub fn welcome(&self, client: u64, microphone: Option<&str>, status: Option<&Value>) {
        self.to(
            client,
            &json!({
                "type": "attached",
                "protocol": PROTOCOL,
                "session": self.session,
                "pid": std::process::id(),
                "microphone": microphone,
                "begun": status.is_some(),
                "at": now().wall_ms,
                "status": status,
            }),
        );
        if let Some(outbox) = lock(&self.clients).get(&client) {
            lock(&outbox.waiting).attached = true;
        }
    }

    pub fn answer(&self, client: u64, id: Option<u64>, refused: Option<Why>) {
        self.to(
            client,
            &match refused {
                None => json!({ "type": "done", "id": id, "at": now().wall_ms }),
                Some(why) => json!({ "type": "refused", "id": id, "why": why }),
            },
        );
    }

    pub fn begun(&self, client: u64, id: Option<u64>, status: &Value) {
        self.to(
            client,
            &json!({ "type": "begun", "id": id, "at": now().wall_ms, "status": status }),
        );
    }

    fn attached(&self) -> Vec<Arc<Outbox>> {
        lock(&self.clients)
            .values()
            .filter(|o| lock(&o.waiting).attached)
            .cloned()
            .collect()
    }

    pub fn tell_all(&self, value: &Value) {
        let line = line(value);
        for outbox in self.attached() {
            outbox.put(Arc::clone(&line));
        }
    }

    pub fn show_all(&self, status: &Value) {
        let line = line(&json!({ "type": "status", "at": now().wall_ms, "status": status }));
        for outbox in self.attached() {
            lock(&outbox.waiting).status = Some(Arc::clone(&line));
            outbox.more.notify_all();
        }
    }

    /// Lets the apps read what is left, and hangs up. Whoever comes now finds
    /// nobody: the thread that listens goes with the process.
    pub fn close(self) {
        let mut open: Vec<u64> = Vec::new();
        for (client, outbox) in lock(&self.clients).iter() {
            outbox.close();
            open.push(*client);
        }
        let until = Instant::now() + LAST_WORDS;
        while !open.is_empty() {
            let left = until.saturating_duration_since(Instant::now());
            let Ok(client) = self.written.recv_timeout(left) else {
                break;
            };
            open.retain(|c| *c != client);
        }
        if let Some(path) = &self.leaves_behind {
            let _ = std::fs::remove_dir_all(path);
        }
    }
}

/// What every conversation needs to know.
struct Door {
    session: Arc<str>,
    clients: Clients,
    tell: Tell,
    writing: Sender<u64>,
}

impl Door {
    fn let_in(&self, client: u64, connection: Connection) {
        let Connection {
            reader,
            mut writer,
            hang_up,
            pid,
        } = connection;
        let outbox = Arc::new(Outbox::default());
        {
            let mut all = lock(&self.clients);
            if all.len() >= MOST_APPS {
                return;
            }
            all.insert(client, Arc::clone(&outbox));
        }
        let (late, stranger) = (Arc::clone(&outbox), Arc::clone(&hang_up));
        let patience = move || {
            std::thread::sleep(ATTACH_WITHIN);
            if !lock(&late.waiting).known {
                late.close();
                stranger();
            }
        };
        let _ = std::thread::Builder::new().spawn(patience);
        let (out, written) = (Arc::clone(&outbox), self.writing.clone());
        let write = move || {
            let sent = std::iter::from_fn(|| out.next())
                .try_for_each(|line| writer.write_all(line.as_bytes()));
            if sent.is_ok() {
                let _ = writer.flush();
            }
            out.close();
            hang_up();
            let _ = written.send(client);
        };
        let (session, tell) = (Arc::clone(&self.session), Arc::clone(&self.tell));
        let clients = Arc::clone(&self.clients);
        let read = move || {
            let attached = converse(client, pid, reader, &session, &outbox, &tell);
            outbox.close();
            lock(&clients).remove(&client);
            if attached {
                tell(News::Left);
            }
        };
        let threads = std::thread::Builder::new().spawn(write);
        if threads
            .and_then(|_| std::thread::Builder::new().spawn(read))
            .is_err()
            && let Some(outbox) = lock(&self.clients).remove(&client)
        {
            outbox.close();
        }
    }
}

#[derive(Deserialize)]
struct Envelope {
    #[serde(rename = "type")]
    kind: String,
    id: Option<u64>,
    session: Option<String>,
}

/// Reads until the app is gone. `true` when it had attached.
fn converse(
    client: u64,
    pid: Option<u32>,
    reader: impl Read,
    session: &str,
    outbox: &Outbox,
    tell: &Tell,
) -> bool {
    let mut reader = BufReader::new(reader);
    let mut attached = false;
    let refuse = |id, why| {
        outbox.put(line(&json!({ "type": "refused", "id": id, "why": why })));
    };
    loop {
        let mut text = Vec::new();
        let n = reader.by_ref().take(LONGEST).read_until(b'\n', &mut text);
        if n.is_err() || text.last() != Some(&b'\n') {
            return attached;
        }
        let value: Value = serde_json::from_slice(&text).unwrap_or_default();
        let envelope = Envelope::deserialize(&value).ok();
        let id = envelope.as_ref().and_then(|e| e.id);
        let named = envelope.as_ref().and_then(|e| e.session.as_deref());
        if !attached {
            let attaches = envelope.as_ref().is_some_and(|e| e.kind == "attach");
            if !attaches || named != Some(session) {
                refuse(id, Why::WrongSession);
                return false;
            }
            attached = true;
            lock(&outbox.waiting).known = true;
            tell(News::Came { client, pid });
        } else if named.is_some_and(|s| s != session) {
            refuse(id, Why::WrongSession);
        } else if let Ok(ask) = Ask::deserialize(&value) {
            tell(News::Asked { client, id, ask });
        } else {
            refuse(id, Why::Unknown);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hear(said: &str) -> (bool, Vec<Value>, Vec<String>) {
        let outbox = Outbox::default();
        let told = Arc::new(Mutex::new(vec![]));
        let tells = Arc::clone(&told);
        let tell: Tell = Arc::new(move |n| {
            lock(&tells).push(match n {
                News::Came { .. } => "came".to_owned(),
                News::Asked { id, ask, .. } => format!("{id:?} {ask:?}"),
                News::Left => "left".to_owned(),
            });
        });
        let attached = converse(1, None, said.as_bytes(), "0f4c", &outbox, &tell);
        outbox.close();
        let lines = std::iter::from_fn(|| outbox.next())
            .map(|l| serde_json::from_str(&l).unwrap())
            .collect();
        let told = lock(&told).clone();
        (attached, lines, told)
    }

    const ATTACH: &str = "{\"type\":\"attach\",\"session\":\"0f4c\"}\n";

    #[test]
    fn refuses_another_recording_and_any_path() {
        for wrong in [
            r#"{"type":"attach","session":"other"}"#,
            r#"{"type":"attach","session":"../0f4c"}"#,
            r#"{"type":"attach","session":"C:\\Users"}"#,
            r#"{"type":"attach"}"#,
            r#"{"type":"finish","session":"0f4c"}"#,
            r#"{"type":"finish"}"#,
            "nonsense",
        ] {
            let (attached, lines, told) = hear(&format!("{wrong}\n{ATTACH}"));
            assert!(!attached && told.is_empty(), "{wrong}");
            assert_eq!(lines.len(), 1);
            assert_eq!(lines[0]["why"], "wrong-session");
        }
    }

    #[test]
    fn takes_commands_for_this_recording_only() {
        let (attached, lines, told) = hear(&format!(
            "{ATTACH}{}\n{}\n{}\n{}\n{}",
            r#"{"type":"pause","id":1}"#,
            r#"{"type":"finish","id":2,"session":"../other"}"#,
            r#"{"type":"keep-recording","id":3,"confirmFromMs":60000,"new":1}"#,
            r#"{"type":"format-disk","id":4}"#,
            // Cut off in the middle.
            r#"{"type":"finish","id":5"#,
        ));
        assert!(attached);
        assert_eq!(
            told,
            [
                "came",
                "Some(1) Pause",
                "Some(3) KeepRecording { confirm_from_ms: 60000 }"
            ]
        );
        assert_eq!(
            lines,
            [
                json!({"type": "refused", "id": 2, "why": "wrong-session"}),
                json!({"type": "refused", "id": 4, "why": "unknown"})
            ]
        );
    }

    #[test]
    fn an_endless_line_ends_the_conversation() {
        let endless = " ".repeat(LONGEST as usize * 3);
        let (attached, lines, told) = hear(&format!("{ATTACH}{endless}\n{ATTACH}"));
        assert!(attached && lines.is_empty());
        assert_eq!(told, ["came"]);
    }

    #[test]
    fn an_app_that_reads_nothing_is_let_go() {
        let outbox = Outbox::default();
        for _ in 0..=MOST_WAITING {
            outbox.put("x\n".into());
        }
        assert!(outbox.next().is_none());
    }
}
