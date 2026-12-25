//! The line of notes to write down, one at a time, on a thread of its own.
//!
//! The platform side hears what happens as lines of JSON ([`Worker::next`]):
//! `{"type":"now",…}` with [`Worker::now`] whenever something changed, and
//! `{"type":"ended","session","redo","why","quiet"}` for every note that was asked for.
//! `why` is `done`, what [`Worker::stop`] was told, or what went wrong:
//! `no-model`, `model`, `engine`, `sound` or `disk`. What was heard until then is
//! in the note's file, and asking for the note again goes on there. `quiet`: the
//! note had its text before, and only its voices were compared. That ends with
//! `done` also when nothing came of it.

use std::collections::VecDeque;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use serde_json::{Value, json};
use transcribe_cpp::CancelToken;

use crate::Trouble;
use crate::engine::Engine;
use crate::heard::Hold;
use crate::job::{self, Control, Job, Step};

/// What to do for something more important than writing down.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Rest {
    #[default]
    No,
    /// Stand still, and go on from there.
    Pause,
    /// Give the memory back as well. Telling the voices apart then begins anew.
    LetGo,
}

struct Current {
    session: String,
    redo: bool,
    quiet: bool,
    duration_ms: u64,
    step: Step,
    at_ms: u64,
    /// Why it is to end.
    end: Option<String>,
}

#[derive(Default)]
struct State {
    waiting: VecDeque<Job>,
    current: Option<Current>,
    rest: Rest,
    /// The engine may be at work, whatever it was told since.
    working: bool,
    ended: VecDeque<Value>,
    changed: bool,
    closing: bool,
}

struct Shared {
    state: Mutex<State>,
    news: Condvar,
    /// Ends what the engine is doing.
    stop: CancelToken,
}

impl Shared {
    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn changed(&self, state: &mut State) {
        state.changed = true;
        self.news.notify_all();
    }

    fn wait<'a>(&self, state: MutexGuard<'a, State>) -> MutexGuard<'a, State> {
        self.news
            .wait(state)
            .unwrap_or_else(PoisonError::into_inner)
    }
}

impl Control for Shared {
    fn go_on(&self) -> Result<(), Trouble> {
        let mut state = self.state();
        loop {
            let ends = state.current.as_ref().is_none_or(|c| c.end.is_some());
            if ends || state.rest == Rest::LetGo {
                return Err(Trouble::Stopped);
            }
            if state.rest == Rest::No {
                self.stop.reset();
                return Ok(());
            }
            state = self.wait(state);
        }
    }

    fn reached(&self, step: Step, at_ms: u64) {
        let mut state = self.state();
        if let Some(current) = &mut state.current {
            (current.step, current.at_ms) = (step, at_ms);
            self.changed(&mut state);
        }
    }
}

pub struct Worker {
    shared: Arc<Shared>,
    thread: Option<thread::JoinHandle<()>>,
}

impl Worker {
    /// `voice` is the folder `voice` in the app's data. `engine` gets the token that interrupts it.
    pub fn new(voice: PathBuf, engine: impl FnOnce(CancelToken) -> Box<dyn Engine>) -> Self {
        let shared = Arc::new(Shared {
            state: Mutex::default(),
            news: Condvar::new(),
            stop: CancelToken::new(),
        });
        let mut engine = engine(shared.stop.clone());
        let own = Arc::clone(&shared);
        let work = move || {
            make_way();
            while let Some(job) = next_job(&own) {
                let why = hear(&own, &job, &voice, engine.as_mut());
                let mut state = own.state();
                (state.current, state.working) = (None, false);
                state.ended.push_back(ended(&job, &why));
                own.changed(&mut state);
            }
        };
        let thread = thread::Builder::new()
            .name("voice-hear".into())
            .spawn(work)
            .ok();
        Self { shared, thread }
    }

    /// Puts a note into the line. One that waits already keeps its place, with the newer wishes.
    pub fn add(&self, job: Job) {
        let mut state = self.shared.state();
        let same = |session: &str, redo: bool| session == job.session && redo == job.redo;
        let current = state.current.as_ref();
        let runs = current.is_some_and(|c| c.end.is_none() && same(&c.session, c.redo));
        if runs {
            return;
        }
        match state.waiting.iter_mut().find(|j| same(&j.session, j.redo)) {
            Some(waits) => *waits = job,
            None => state.waiting.push_back(job),
        }
        self.shared.changed(&mut state);
    }

    /// Ends one note, or all of them. What was heard stays.
    pub fn stop(&self, session: Option<&str>, why: &str) {
        let mut state = self.shared.state();
        let meant = |s: &str| session.is_none_or(|session| session == s);
        if let Some(current) = state.current.as_mut().filter(|c| meant(&c.session)) {
            current.end.get_or_insert_with(|| why.to_owned());
            self.shared.stop.cancel();
        }
        let (gone, stay): (VecDeque<Job>, VecDeque<Job>) =
            state.waiting.drain(..).partition(|j| meant(&j.session));
        state.waiting = stay;
        state.ended.extend(gone.iter().map(|job| ended(job, why)));
        self.shared.changed(&mut state);
    }

    pub fn rest(&self, rest: Rest) {
        let mut state = self.shared.state();
        if state.rest == rest {
            return;
        }
        state.rest = rest;
        // Words, and two voices that are compared, are given up in the middle and heard again. The
        // voices of a whole note cannot be told apart from the middle on: there only the next part waits.
        let short = state
            .current
            .as_ref()
            .is_some_and(|c| c.step != Step::Voices);
        if rest == Rest::LetGo || (rest == Rest::Pause && short) {
            self.shared.stop.cancel();
        }
        self.shared.changed(&mut state);
    }

    /// `{current: {session, redo, quiet, step, atMs, durationMs} | null, waiting: [{session, redo}],
    /// resting, working}`. `step` is `voices`, `words` or `alike`. `working`: the engine has not let go yet.
    pub fn now(&self) -> Value {
        now(&self.shared.state())
    }

    /// The next line, or an empty one when nothing happened in time.
    pub fn next(&self, wait: Duration) -> String {
        let nothing = |s: &mut State| s.ended.is_empty() && !s.changed;
        let waited = self
            .shared
            .news
            .wait_timeout_while(self.shared.state(), wait, nothing);
        let (mut state, _) = waited.unwrap_or_else(PoisonError::into_inner);
        if let Some(ended) = state.ended.pop_front() {
            return ended.to_string();
        }
        if std::mem::take(&mut state.changed) {
            let mut line = now(&state);
            line["type"] = "now".into();
            return line.to_string();
        }
        String::new()
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        self.stop(None, "stopped");
        let mut state = self.shared.state();
        state.closing = true;
        self.shared.changed(&mut state);
        drop(state);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn now(state: &State) -> Value {
    let current = state.current.as_ref().map(|c| {
        json!({
            "session": c.session, "redo": c.redo, "quiet": c.quiet, "step": c.step.word(),
            "atMs": c.at_ms, "durationMs": c.duration_ms,
        })
    });
    let waiting = state
        .waiting
        .iter()
        .map(|j| json!({ "session": j.session, "redo": j.redo }));
    json!({
        "current": current,
        "waiting": waiting.collect::<Vec<_>>(),
        "resting": state.rest != Rest::No,
        "working": state.working,
    })
}

fn ended(job: &Job, why: &str) -> Value {
    json!({
        "type": "ended", "session": job.session, "redo": job.redo, "why": why,
        "quiet": job.is_quiet(),
    })
}

/// Waits for the next note. `None`: there will be no more.
fn next_job(shared: &Shared) -> Option<Job> {
    let mut state = shared.state();
    loop {
        if state.closing {
            return None;
        }
        if let Some(job) = state.waiting.pop_front() {
            state.current = Some(Current {
                session: job.session.clone(),
                redo: job.redo,
                quiet: job.is_quiet(),
                duration_ms: job.duration_ms,
                step: if job.is_quiet() {
                    Step::Alike
                } else {
                    Step::Voices
                },
                at_ms: 0,
                end: None,
            });
            shared.changed(&mut state);
            return Some(job);
        }
        state = shared.wait(state);
    }
}

/// Writes one note down and returns why it ended.
fn hear(shared: &Shared, job: &Job, voice: &std::path::Path, engine: &mut dyn Engine) -> String {
    // Without a folder there is nothing to hold, and the note ends with `disk`.
    let _hold = Hold::on(&voice.join("sessions").join(&job.session)).ok();
    loop {
        {
            let mut state = shared.state();
            state.working = false;
            loop {
                if let Some(why) = state.current.as_ref().and_then(|c| c.end.clone()) {
                    return why;
                }
                if state.rest == Rest::No {
                    break;
                }
                state = shared.wait(state);
            }
            shared.stop.reset();
            state.working = true;
        }
        let done = catch_unwind(AssertUnwindSafe(|| job::run(job, voice, engine, shared)));
        let why = match done {
            Ok(Ok(())) => "done",
            // Told to end, or to let go: the top of the loop knows.
            Ok(Err(Trouble::Stopped)) => continue,
            Ok(Err(Trouble::NoModel)) => "no-model",
            Ok(Err(Trouble::Model)) => "model",
            Ok(Err(Trouble::Sound)) => "sound",
            Ok(Err(Trouble::Disk)) => "disk",
            Ok(Err(Trouble::Engine | Trouble::Cut(_))) | Err(_) => "engine",
        };
        return why.to_owned();
    }
}

/// Lets the screen go first. Threads the engine starts later inherit it.
fn make_way() {
    #[cfg(target_os = "android")]
    // SAFETY: it changes nothing but how often this thread runs; 0 is the thread itself.
    unsafe {
        libc::setpriority(libc::PRIO_PROCESS, 0, 5);
    }
}

#[cfg(test)]
mod tests;
