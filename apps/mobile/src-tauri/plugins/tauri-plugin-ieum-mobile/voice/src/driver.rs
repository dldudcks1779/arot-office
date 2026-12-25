//! The loop around `ieum_voice_core::recorder::Recorder`.
//!
//! The platform hands over sound and events from any thread and never waits for
//! the disk. It takes what there is to do with [`Driver::next`], one line of
//! JSON each:
//!
//! * the core's `Command`s as they are: `open`, `close`, `notify`, `finished`,
//! * `{"type":"status","status":{…}}`, the core's `Status`, whenever more than
//!   its running times and its level changed.
//!
//! `finished` is the last line. Until then the process must live.

use std::collections::VecDeque;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use std::{io, thread};

use ieum_voice_core::clock::Now;
use ieum_voice_core::machine::{Command, Event, Limits, Notice, Platform};
use ieum_voice_core::recorder::{Options, Pcm, Recorder, Status, SyncJob};
use ieum_voice_core::session::{FinishReason, Reason, State};
use ieum_voice_core::{Error, Result};
use serde::{Deserialize, Serialize};

use crate::clock::Clock;
use crate::disk;

/// How long the loop rests when nothing comes in.
const TICK: Duration = Duration::from_millis(100);
/// Sound that waits while the loop is held up by the disk. Beyond it new sound
/// is dropped, and the core notes the break.
const MOST_WAITING_MS: u64 = 5 * 60_000;
const DISK_EVERY_MS: i64 = 10_000;
/// A note clock that runs this far from the one the screen shows is told anew.
const CLOCK_OFF_MS: i64 = 1_000;
/// Panics the recording outlives, and the rest before it goes on.
const MOST_FALLS: u32 = 20;
const REOPEN_EVERY_MS: i64 = 500;
/// How long a program that is being ended waits for a folder to open again.
const ENDING_MS: i64 = 3_000;
/// Stream numbers after a fall begin this much higher, so that news about the
/// streams from before it is recognized as old.
const NUMBERS: u64 = 1_000_000;
/// Opus effort the core suggests for phones.
const COMPLEXITY: i32 = 5;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// `None` follows the system's default.
    pub microphone: Option<String>,
    /// Go on in a folder whose recorder is gone, and why it is. `None` begins a
    /// new one.
    pub resume: Option<Reason>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Next {
    Line(String),
    Nothing,
    /// The recording is over and every line has been taken.
    Ended,
}

pub struct Driver {
    shared: Arc<Shared>,
}

#[derive(Default)]
struct Shared {
    inbox: Mutex<Inbox>,
    came: Condvar,
    outbox: Mutex<Outbox>,
    told: Condvar,
    latest: Mutex<Latest>,
    /// Lets a test wait for the loop.
    #[cfg(test)]
    turns: std::sync::atomic::AtomicU64,
}

#[derive(Default)]
struct Inbox {
    items: VecDeque<Item>,
    waiting_ms: u64,
}

#[derive(Default)]
struct Outbox {
    lines: VecDeque<String>,
    ended: bool,
}

#[derive(Default)]
struct Latest {
    status: Option<Status>,
    /// The loudest since the last question.
    level: f32,
}

enum Item {
    Sound(Piece),
    Event(Event),
    #[cfg(any(test, feature = "test-panic"))]
    Panic,
}

struct Piece {
    number: u64,
    pcm: Vec<i16>,
    rate: u32,
    channels: u16,
    boot_ms: i64,
}

impl Piece {
    fn length_ms(&self) -> u64 {
        let frames = self.pcm.len() as u64 / u64::from(self.channels.max(1));
        frames * 1000 / u64::from(self.rate.max(1))
    }
}

/// None of the locks is held while something could panic, and what they guard
/// stays whole even then.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Driver {
    /// Opens the folder, so that a failure is known at once, and starts the loop.
    pub fn start(dir: &Path, settings: &Settings, clock: Clock) -> Result<Self> {
        let options = Options {
            platform: Platform::Phone,
            microphone: settings.microphone.clone(),
            complexity: COMPLEXITY,
            limits: Limits::default(),
        };
        let now = clock();
        let recorder = match &settings.resume {
            None => Recorder::start(dir, &options, now)?,
            Some(why) => Recorder::resume(dir, &options, why.clone(), now)?,
        };
        let shared = Arc::new(Shared::default());
        let (jobs, work) = mpsc::channel::<SyncJob>();
        spawn("voice-disk", move || {
            for job in work {
                // The recorder sees by itself that a job failed or fell.
                let _ = catch_unwind(AssertUnwindSafe(|| job.run()));
            }
        })?;
        let looper = Loop {
            dir: dir.to_owned(),
            options,
            clock,
            shared: Arc::clone(&shared),
            jobs,
            recorder: Some(recorder),
            items: VecDeque::new(),
            base: 0,
            said: None,
            anchor: 0,
            disk_at: now.boot_ms,
            falls: 0,
            reopen_at: 0,
            ending_since: None,
        };
        spawn("voice-loop", move || looper.run())?;
        Ok(Self { shared })
    }

    /// Sound of the stream `number`, whose last sample was captured at `boot_ms`
    /// on the clock of [`crate::clock::system`]. Never waits for the disk.
    pub fn sound(&self, number: u64, pcm: Vec<i16>, rate: u32, channels: u16, boot_ms: i64) {
        let piece = Piece {
            number,
            pcm,
            rate,
            channels,
            boot_ms,
        };
        let length_ms = piece.length_ms();
        let mut inbox = lock(&self.shared.inbox);
        if inbox.waiting_ms + length_ms > MOST_WAITING_MS {
            return;
        }
        inbox.waiting_ms += length_ms;
        // The loop is not woken: it comes by often enough.
        inbox.items.push_back(Item::Sound(piece));
    }

    pub fn event(&self, event: Event) {
        lock(&self.shared.inbox).items.push_back(Item::Event(event));
        self.shared.came.notify_all();
    }

    /// The next thing to do, or `Nothing` when none came up in time.
    #[must_use]
    pub fn next(&self, wait: Duration) -> Next {
        let until = Instant::now() + wait;
        let mut outbox = lock(&self.shared.outbox);
        loop {
            if let Some(line) = outbox.lines.pop_front() {
                return Next::Line(line);
            }
            if outbox.ended {
                return Next::Ended;
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Next::Nothing;
            }
            outbox = self
                .shared
                .told
                .wait_timeout(outbox, left)
                .unwrap_or_else(PoisonError::into_inner)
                .0;
        }
    }

    /// The core's `Status` as JSON, with the loudest sound since the last call.
    #[must_use]
    pub fn status(&self) -> Option<String> {
        let mut latest = lock(&self.shared.latest);
        let level = std::mem::take(&mut latest.level);
        let mut status = latest.status.clone()?;
        status.level = level;
        serde_json::to_string(&status).ok()
    }

    /// Panics inside the loop.
    #[cfg(any(test, feature = "test-panic"))]
    pub fn fall(&self) {
        lock(&self.shared.inbox).items.push_back(Item::Panic);
    }
}

fn spawn(name: &str, work: impl FnOnce() + Send + 'static) -> io::Result<()> {
    thread::Builder::new()
        .name(name.to_owned())
        .spawn(work)
        .map(drop)
}

struct Loop {
    dir: PathBuf,
    options: Options,
    clock: Clock,
    shared: Arc<Shared>,
    jobs: Sender<SyncJob>,
    /// `None` after a panic, until the folder is open again.
    recorder: Option<Recorder>,
    items: VecDeque<Item>,
    base: u64,
    said: Option<Said>,
    /// Boot time at which the note clock would have stood at zero.
    anchor: i64,
    disk_at: i64,
    falls: u32,
    reopen_at: i64,
    ending_since: Option<i64>,
}

/// What of a status is worth a line of its own.
#[derive(PartialEq)]
struct Said {
    state: State,
    saving: bool,
    no_sound: bool,
    others: Vec<String>,
    pick: Option<(String, bool)>,
    microphone: Option<String>,
    open_gap: Option<String>,
    confirm_from_ms: Option<u64>,
    notices: Vec<std::mem::Discriminant<Notice>>,
}

impl Said {
    fn of(s: &Status) -> Self {
        Self {
            state: s.state,
            saving: s.saving,
            no_sound: s.no_sound,
            others: s.others.iter().map(|m| m.id.clone()).collect(),
            pick: s.pick.as_ref().map(|p| (p.device.id.clone(), p.silent)),
            microphone: s.microphone.as_ref().map(|m| m.id.clone()),
            open_gap: s.open_gap.as_ref().map(|g| g.reason.clone().into()),
            confirm_from_ms: s.confirm_from_ms,
            notices: s.notices.iter().map(std::mem::discriminant).collect(),
        }
    }
}

#[derive(Serialize)]
#[serde(tag = "type", rename = "status")]
struct StatusLine<'a> {
    status: &'a Status,
}

impl Loop {
    fn run(mut self) {
        loop {
            self.take();
            // A panic costs the piece it happened on. The recording goes on in a
            // new sound file, as it would after the process had died, but without
            // asking the system for a microphone service it may refuse.
            match catch_unwind(AssertUnwindSafe(|| self.turn())) {
                Ok(false) => {}
                Ok(true) => break,
                Err(_) => self.fell(),
            }
            #[cfg(test)]
            (self.shared.turns).fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        }
        lock(&self.shared.outbox).ended = true;
        self.shared.told.notify_all();
    }

    /// Waits for a tick, or less when an event comes in, and takes what is there.
    fn take(&mut self) {
        let has_event = |i: &Inbox| i.items.iter().any(|i| !matches!(i, Item::Sound(_)));
        let mut inbox = lock(&self.shared.inbox);
        if !has_event(&inbox) {
            inbox = self
                .shared
                .came
                .wait_timeout(inbox, TICK)
                .unwrap_or_else(PoisonError::into_inner)
                .0;
        }
        inbox.waiting_ms = 0;
        self.items.append(&mut inbox.items);
        drop(inbox);
        // Of two open microphones the older one's sound goes first, or the core
        // would take the newer one's for what both heard.
        let all = self.items.make_contiguous();
        for run in all.split_mut(|i| !matches!(i, Item::Sound(_))) {
            run.sort_by_key(|i| match i {
                Item::Sound(p) => p.number,
                _ => 0,
            });
        }
    }

    /// `true` when the recording is over.
    fn turn(&mut self) -> bool {
        if self.recorder.is_none() && !self.reopen() {
            return self.gave_up();
        }
        let Some(recorder) = &mut self.recorder else {
            return false;
        };
        while let Some(item) = self.items.pop_front() {
            let now = (self.clock)();
            match item {
                Item::Sound(p) => {
                    let Some(number) = p.number.checked_sub(self.base) else {
                        continue;
                    };
                    let at = now.earlier((now.boot_ms - p.boot_ms).max(0));
                    recorder.push(number, Pcm::I16(&p.pcm), p.rate, p.channels, at);
                }
                Item::Event(event) => {
                    if let Some(event) = renumbered(event, self.base) {
                        recorder.event(event, now);
                    }
                }
                #[cfg(any(test, feature = "test-panic"))]
                #[allow(clippy::panic)]
                Item::Panic => panic!("a test asked for it"),
            }
        }
        let now = (self.clock)();
        if now.boot_ms >= self.disk_at {
            self.disk_at = now.boot_ms + DISK_EVERY_MS;
            if let Some(bytes) = disk::free(&self.dir) {
                recorder.event(Event::DiskFree { bytes }, now);
            }
        }
        let step = recorder.poll(now);
        if let Some(job) = step.sync {
            // Fails only when the thread is gone; then the job is dropped, and
            // the recorder tells that it cannot write.
            let _ = self.jobs.send(job);
        }
        let status = recorder.status();
        let mut lines = Vec::new();
        let mut over = false;
        for command in step.commands {
            over |= matches!(command, Command::Finished { .. });
            lines.extend(serde_json::to_string(&numbered(command, self.base)).ok());
        }
        // Before the commands: whoever does them can ask how things stand.
        self.tell_status(&status, now);
        {
            let mut latest = lock(&self.shared.latest);
            latest.level = latest.level.max(status.level);
            latest.status = Some(status);
        }
        self.tell(lines);
        over
    }

    fn tell_status(&mut self, status: &Status, now: Now) {
        let said = Said::of(status);
        let anchor = now.boot_ms - status.duration_ms as i64;
        let off = status.state == State::Recording && (anchor - self.anchor).abs() > CLOCK_OFF_MS;
        if off || self.said.as_ref() != Some(&said) {
            self.said = Some(said);
            self.anchor = anchor;
            let line = serde_json::to_string(&StatusLine { status });
            self.tell(line.into_iter().collect());
        }
    }

    fn tell(&self, lines: Vec<String>) {
        if !lines.is_empty() {
            lock(&self.shared.outbox).lines.extend(lines);
            self.shared.told.notify_all();
        }
    }

    /// After a panic nothing of the recorder is trusted any more.
    fn fell(&mut self) {
        self.falls += 1;
        self.recorder = None;
        self.base += NUMBERS;
        self.reopen_at = 0;
        let close = serde_json::to_string(&Command::Close { number: None });
        self.tell(close.into_iter().collect());
    }

    fn reopen(&mut self) -> bool {
        let now = (self.clock)();
        self.items.retain(|i| !matches!(i, Item::Sound(_)));
        let ending = |i: &Item| matches!(i, Item::Event(Event::SystemEnding));
        if self.items.iter().any(ending) {
            self.ending_since.get_or_insert(now.boot_ms);
        }
        if self.falls > MOST_FALLS || now.boot_ms < self.reopen_at {
            return false;
        }
        self.reopen_at = now.boot_ms + REOPEN_EVERY_MS;
        match Recorder::resume(&self.dir, &self.options, Reason::Recorder, now) {
            Ok(recorder) => {
                self.recorder = Some(recorder);
                self.said = None;
                true
            }
            // It had just finished when it fell.
            Err(Error::Closed) => {
                self.falls = MOST_FALLS + 1;
                false
            }
            // A last disk job still holds the folder, or the disk is in trouble.
            Err(_) => false,
        }
    }

    /// `true` when the folder will not be opened any more. Its sound is there,
    /// and a recovery finds it.
    fn gave_up(&mut self) -> bool {
        let now = (self.clock)().boot_ms;
        let late = self.ending_since.is_some_and(|t| now - t >= ENDING_MS);
        if self.falls <= MOST_FALLS && !late {
            return false;
        }
        let finished = Command::Finished {
            reason: FinishReason::Other,
            complete: false,
        };
        self.tell(serde_json::to_string(&finished).into_iter().collect());
        true
    }
}

/// The core's stream numbers as the platform knows them.
fn numbered(command: Command, base: u64) -> Command {
    match command {
        Command::Open {
            number,
            device,
            keep_current,
        } => Command::Open {
            number: base + number,
            device,
            keep_current,
        },
        Command::Close { number } => Command::Close {
            number: number.map(|n| base + n),
        },
        other => other,
    }
}

/// The other way round. `None`: about a stream from before a fall.
fn renumbered(event: Event, base: u64) -> Option<Event> {
    Some(match event {
        Event::Opened {
            number,
            device,
            restarted,
        } => Event::Opened {
            number: number.checked_sub(base)?,
            device,
            restarted,
        },
        Event::OpenFailed { number, why } => Event::OpenFailed {
            number: number.checked_sub(base)?,
            why,
        },
        Event::Lost { number } => Event::Lost {
            number: number.checked_sub(base)?,
        },
        other => other,
    })
}

#[cfg(test)]
mod tests;
