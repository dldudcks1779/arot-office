//! The recording itself: the loop between the microphones, the core, the disk
//! and the apps.
//!
//! What a recording does is decided in the core. Here is only who does it:
//!
//! * the sound thread of the system puts sound into a ring ([`crate::ring`]);
//! * this loop, on the main thread, takes it to the core and does what the core
//!   says. If it dies, the process dies, and the app sees that;
//! * one thread brings the sound safely to disk, however slow the disk is;
//! * others watch the microphones, the free space, the apps and the system, keep
//!   the computer awake, and start the app.
//!
//! A new recording waits for its app to say `begin` before it opens the
//! microphone, and goes away when that does not come: by then the person may have
//! been told that it did not start (see [`crate::channel`]). One that goes on after a recorder died does not wait, because
//! the app may be gone as well.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use ieum_voice_core::Error;
use ieum_voice_core::clock::{Now, from_iso};
use ieum_voice_core::machine::{Command, Event, Limits, Platform};
use ieum_voice_core::recorder::{Options, Pcm, Recorder, Status, Step, SyncJob};
use ieum_voice_core::session::{self, FinishReason, Reason, State};
use serde_json::{Value, json};

use crate::Failure;
use crate::channel::{self, Ask, Server, Why};
use crate::clock::now;
use crate::home::Home;
use crate::microphone::{self, Microphones};
use crate::os::{self, Power, PowerStatus, Process};
use crate::presence::Presence;

/// How long the loop waits for something to happen before it looks by itself.
const TURN: Duration = Duration::from_millis(40);
const SHOW_EVERY_MS: i64 = 100;
const POWER_EVERY: Duration = Duration::from_secs(1);
const DISK_EVERY: Duration = Duration::from_secs(5);
/// How long a new recorder waits for its app.
#[cfg(not(feature = "test-input"))]
const PATIENCE: Duration = Duration::from_secs(30);
#[cfg(feature = "test-input")]
use crate::test_input::PATIENCE;

#[derive(Debug)]
pub struct Order {
    pub home: Home,
    pub session: String,
    pub microphone: Option<String>,
    /// Go on in a folder whose recorder died.
    pub resume: bool,
    /// When the app last saw that one alive, and what the person last asked.
    pub seen: Option<i64>,
    pub then: Option<Ask>,
    /// The app's process, and how to start the app again.
    pub app: u32,
    pub relaunch: Vec<String>,
}

enum News {
    Microphone(microphone::News),
    App(channel::News),
    AppGone(u32),
    DiskFree(u64),
    Power(PowerStatus),
    /// Dropping what came with it says that everything is on disk.
    SystemEnding(Sender<()>),
}

type TellEnding = Box<dyn Fn(Sender<()>) + Send + Sync>;
static SYSTEM_ENDING: OnceLock<TellEnding> = OnceLock::new();

/// Call it before any other thread starts.
pub fn listen_to_the_system() {
    os::on_system_end(os::tell_and_wait(|done| match SYSTEM_ENDING.get() {
        Some(tell) => tell(done),
        // Nothing is recorded yet.
        None => std::process::exit(0),
    }));
}

pub fn run(order: &Order) -> Result<(), Failure> {
    let _only_one = order.home.only_one()?;
    let dir = order.home.session(&order.session, !order.resume)?;
    let (tell, news) = channel::<News>();

    // First of all: a recording that nobody can reach could not be ended.
    let to_loop = tell.clone();
    let app = move |n| drop(to_loop.send(News::App(n)));
    let server = Server::start(&order.session, Arc::new(app)).map_err(|_| Failure::Io)?;
    let mut recorder = None;
    if order.resume {
        recorder = begin(order, &dir)?;
        if recorder.is_none() {
            return Ok(());
        }
    } else if holds_a_recording(&dir) {
        return Err(Failure::Closed);
    }
    order
        .home
        .say_how_to_reach(&order.session, &server.address)
        .map_err(|_| Failure::Io)?;

    let to_loop = tell.clone();
    let _ = SYSTEM_ENDING.set(Box::new(move |done| {
        let _ = to_loop.send(News::SystemEnding(done));
    }));
    let mut watched = Watched {
        presence: Presence::default(),
        tell: tell.clone(),
    };
    watched.is_app(order.app);
    let mut begins = None;
    if recorder.is_none() {
        begins = wait_for_the_word(&news, order, &server, &mut watched);
        if let Some((client, id)) = begins {
            recorder = begin(order, &dir).unwrap_or_else(|e| {
                let why = match e {
                    Failure::Closed => Why::Closed,
                    Failure::InUse | Failure::Locked => Why::InUse,
                    _ => Why::Io,
                };
                server.answer(client, id, Some(why));
                None
            });
        }
    }
    let Some(recorder) = recorder else {
        order.home.cannot_be_reached();
        server.close();
        // Only when the app has put nothing there.
        let _ = std::fs::remove_dir(&dir);
        return Ok(());
    };

    let to_loop = tell.clone();
    let mic: microphone::Tell = Arc::new(move |n| drop(to_loop.send(News::Microphone(n))));
    microphone::watch(Arc::clone(&mic));
    watch_disk(dir, tell.clone());
    let mut work = Loop {
        recorder,
        microphones: Microphones::new(mic),
        server,
        watched,
        powered: PowerStatus::default(),
        needed: None,
        stay_awake: keep_awake(tell),
        disk: Disk::default(),
        order,
        show_at: i64::MIN,
        ending: Vec::new(),
        done: false,
    };
    if let Some((client, id)) = begins {
        let status = work.recorder.status();
        let status = work.with_power(&status);
        work.server.begun(client, id, &status);
    }
    work.run(&news, order.then.clone());
    order.home.cannot_be_reached();
    work.server.close();
    Ok(())
}

fn holds_a_recording(dir: &Path) -> bool {
    !matches!(session::read(dir), Ok(None)) || dir.join("audio").exists()
}

/// Waits until an app says `begin`, and gives where to answer. `None` when the
/// one who started this has given up, or is gone.
fn wait_for_the_word(
    news: &Receiver<News>,
    order: &Order,
    server: &Server,
    watched: &mut Watched,
) -> Option<(u64, Option<u64>)> {
    let until = Instant::now() + PATIENCE;
    loop {
        let left = until.saturating_duration_since(Instant::now());
        match news.recv_timeout(left).ok()? {
            News::App(channel::News::Came { client, pid }) => {
                if let Some(pid) = pid {
                    watched.is_app(pid);
                }
                watched.presence.attached(now().boot_ms);
                server.welcome(client, order.microphone.as_deref(), None);
            }
            News::App(channel::News::Left) => {
                if watched.presence.detached(now().boot_ms) {
                    return None;
                }
            }
            News::App(channel::News::Asked {
                client,
                id,
                ask: Ask::Begin,
            }) => return Some((client, id)),
            News::App(channel::News::Asked { client, id, .. }) => {
                server.answer(client, id, Some(Why::Unknown));
            }
            News::AppGone(pid) => {
                watched.presence.process_gone(pid, now().boot_ms);
                if pid == order.app {
                    return None;
                }
            }
            News::SystemEnding(_) => return None,
            News::Microphone(_) | News::DiskFree(_) | News::Power(_) => {}
        }
    }
}

/// `None` when there is nothing left to record: the one before had ended, and
/// only its last steps were missing.
fn begin(order: &Order, dir: &Path) -> Result<Option<Recorder>, Failure> {
    let options = Options {
        platform: Platform::Computer,
        microphone: order.microphone.clone(),
        complexity: 10,
        limits: Limits::default(),
    };
    let now = now();
    let made = if order.resume {
        let why = why_it_stopped(dir, &options.limits, order.seen, now);
        match Recorder::resume_seen(dir, &options, why, order.seen, now) {
            Err(Error::Closed) if session::recover(dir).is_ok() => return Ok(None),
            made => made,
        }
    } else {
        Recorder::start(dir, &options, now)
    };
    made.map(Some).map_err(|e| match e {
        Error::Closed => Failure::Closed,
        Error::InUse => Failure::InUse,
        Error::Locked => Failure::Locked,
        _ => Failure::Io,
    })
}

/// An app that runs starts a dead recorder again within seconds. When far more
/// time has passed, the computer was asleep, and then the person is asked first.
fn why_it_stopped(dir: &Path, limits: &Limits, seen: Option<i64>, now: Now) -> Reason {
    let alive = seen.or_else(|| {
        // All that is known without the app: the last sound, or since when it
        // was waiting for some.
        let session = session::read(dir).ok().flatten()?;
        from_iso(match &session.open_gap {
            Some(gap) => &gap.since,
            None => session.sound_until.as_deref()?,
        })
    });
    if alive.is_some_and(|t| now.wall_ms - t > limits.long_break_ms) {
        Reason::Sleep
    } else {
        Reason::Recorder
    }
}

/// Keeps the computer awake while the last thing it was told is `true`. Asking
/// the system may mean starting a program or waiting for a service.
fn keep_awake(tell: Sender<News>) -> Sender<bool> {
    let (say, told) = channel::<bool>();
    std::thread::spawn(move || {
        let mut power = Power::new();
        let mut wanted = false;
        loop {
            match told.recv_timeout(POWER_EVERY) {
                Ok(w) => wanted = told.try_iter().last().unwrap_or(w),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            if tell.send(News::Power(power.keep(wanted))).is_err() {
                return;
            }
        }
    });
    say
}

/// Who the app is, and the threads that wait for its processes to end.
struct Watched {
    presence: Presence,
    tell: Sender<News>,
}

impl Watched {
    fn is_app(&mut self, pid: u32) {
        if !self.presence.is_app(pid) {
            return;
        }
        // Held from here on, so that its number stays its own.
        let process = Process::open(pid);
        let tell = self.tell.clone();
        std::thread::spawn(move || {
            if let Some(process) = process {
                process.wait();
            }
            let _ = tell.send(News::AppGone(pid));
        });
    }
}

fn watch_disk(dir: PathBuf, tell: Sender<News>) {
    let look = move || {
        #[cfg(feature = "test-input")]
        if let Some(rig) = crate::test_input::rig() {
            return (rig.free_bytes(), Duration::from_millis(50));
        }
        (os::free_bytes(&dir), DISK_EVERY)
    };
    std::thread::spawn(move || {
        loop {
            let (free, pause) = look();
            if free.is_some_and(|f| tell.send(News::DiskFree(f)).is_err()) {
                return;
            }
            std::thread::sleep(pause);
        }
    });
}

/// The thread that waits for the disk, so that the sound does not.
#[derive(Default)]
struct Disk(Option<Sender<SyncJob>>);

impl Disk {
    /// A job that is lost on the way is noticed by the recorder.
    fn run(&mut self, job: SyncJob) {
        let jobs = self.0.get_or_insert_with(|| {
            let (give, jobs) = channel::<SyncJob>();
            std::thread::spawn(move || {
                for job in jobs {
                    let _ = job.run();
                }
            });
            give
        });
        if jobs.send(job).is_err() {
            self.0 = None;
        }
    }
}

struct Loop<'a> {
    recorder: Recorder,
    microphones: Microphones,
    server: Server,
    watched: Watched,
    powered: PowerStatus,
    /// What the thread that keeps the computer awake was told last.
    needed: Option<bool>,
    stay_awake: Sender<bool>,
    disk: Disk,
    order: &'a Order,
    show_at: i64,
    /// Let go once everything is on disk.
    ending: Vec<Sender<()>>,
    done: bool,
}

impl Loop<'_> {
    /// `then` was asked of the recorder that died: it comes before the microphone
    /// is opened.
    fn run(&mut self, news: &Receiver<News>, then: Option<Ask>) {
        let mut heard = Vec::new();
        if !self.watched.presence.is_attached() {
            self.recorder.event(Event::AppLeft, now());
        }
        if let Some(ask) = then {
            let ends = matches!(ask, Ask::Finish | Ask::DiscardAndFinish { .. });
            if ends {
                self.recorder.was_to_end();
            }
            if self.ask(ask, now()).is_err() && ends {
                // The question it answered did not live to be answered.
                let _ = self.ask(Ask::Finish, now());
            }
        }
        while !self.done {
            // The sound that came before the news comes first.
            self.fetch_sound();
            for n in heard {
                self.hear(n);
            }
            self.poll();
            self.look_after_the_app();
            self.show();
            // It sleeps here, and whatever happens wakes it.
            let first = news.recv_timeout(TURN).ok();
            heard = first.into_iter().chain(news.try_iter()).collect();
        }
    }

    fn fetch_sound(&mut self) {
        let recorder = &mut self.recorder;
        self.microphones
            .fetch(|number, values, rate, channels, at| {
                recorder.push(number, Pcm::F32(values), rate, channels, at);
            });
    }

    fn hear(&mut self, news: News) {
        let now = now();
        match news {
            News::Microphone(n) => {
                for event in self.microphones.news(n) {
                    self.recorder.event(event, now);
                }
            }
            News::Power(status) => self.powered = status,
            News::DiskFree(bytes) => self.recorder.event(Event::DiskFree { bytes }, now),
            News::AppGone(pid) => self.watched.presence.process_gone(pid, now.boot_ms),
            News::SystemEnding(done) => {
                self.ending.push(done);
                self.recorder.event(Event::SystemEnding, now);
            }
            News::App(channel::News::Came { client, pid }) => {
                if let Some(pid) = pid {
                    self.watched.is_app(pid);
                }
                self.watched.presence.attached(now.boot_ms);
                self.recorder.event(Event::AppCame, now);
                let status = self.recorder.status();
                let status = self.with_power(&status);
                (self.server).welcome(client, self.recorder.chosen(), Some(&status));
            }
            News::App(channel::News::Left) => {
                if self.watched.presence.detached(now.boot_ms) {
                    self.recorder.event(Event::AppLeft, now);
                }
            }
            News::App(channel::News::Asked { client, id, ask }) => {
                let refused = self.ask(ask, now).err();
                self.server.answer(client, id, refused);
            }
        }
    }

    fn ask(&mut self, ask: Ask, now: Now) -> Result<(), Why> {
        let status = self.recorder.status();
        let is_open = |from| status.confirm_from_ms == Some(from);
        let event = match ask {
            Ask::Leave => {
                self.watched.presence.leaves();
                return Ok(());
            }
            Ask::SystemIsEnding => {
                self.watched.presence.system_is_ending(now.boot_ms);
                return Ok(());
            }
            _ if status.state == State::Finished => return Err(Why::Finished),
            // It has.
            Ask::Begin => return Err(Why::Unknown),
            Ask::Pause => Event::Pause,
            Ask::Resume => Event::Resume,
            Ask::Pick { device } => Event::Pick {
                device: Some(device),
            },
            Ask::Finish => Event::Finish {
                reason: FinishReason::Person,
            },
            Ask::KeepRecording { confirm_from_ms } if is_open(confirm_from_ms) => {
                Event::KeepRecording { confirm_from_ms }
            }
            Ask::DiscardAndFinish { confirm_from_ms } if is_open(confirm_from_ms) => {
                Event::DiscardAndFinish { confirm_from_ms }
            }
            Ask::KeepRecording { .. } | Ask::DiscardAndFinish { .. } => {
                return Err(Why::OutOfDate);
            }
            #[cfg(feature = "test-input")]
            Ask::Test(change) => {
                if let Some(rig) = crate::test_input::rig() {
                    rig.change(change);
                }
                return Ok(());
            }
        };
        self.recorder.event(event, now);
        Ok(())
    }

    fn poll(&mut self) {
        let Step { commands, sync } = self.recorder.poll(now());
        // A microphone that is closed again in the same breath is never opened.
        let closing = commands
            .iter()
            .rposition(|c| matches!(c, Command::Close { number: None }));
        for (i, command) in commands.into_iter().enumerate() {
            match command {
                Command::Open { .. } if closing.is_some_and(|c| i < c) => {}
                Command::Open {
                    number,
                    device,
                    keep_current,
                } => {
                    if !keep_current {
                        self.microphones.close(None);
                    }
                    self.microphones.open(number, device);
                }
                Command::Close { number } => self.microphones.close(number),
                Command::Notify { notice } => {
                    let news = json!({ "type": "notice", "notice": notice });
                    self.server.tell_all(&news);
                }
                Command::Finished { reason, complete } => {
                    self.done = true;
                    self.server.tell_all(&json!({
                        "type": "finished",
                        "reason": reason,
                        "complete": complete,
                    }));
                }
            }
        }
        if let Some(job) = sync {
            self.disk.run(job);
        }
    }

    fn look_after_the_app(&mut self) {
        if os::going_down() || !self.watched.presence.poll(now().boot_ms) {
            return;
        }
        let last = self.watched.presence.last_gone();
        if last.is_some_and(|pid| self.order.home.has_left(pid)) {
            return self.watched.presence.leaves();
        }
        let command = self.order.relaunch.clone();
        // The system takes its time, half a minute behind some virus scanners.
        std::thread::spawn(move || {
            #[cfg(feature = "test-input")]
            if let Some(rig) = crate::test_input::rig() {
                rig.slow_start();
            }
            if let Some((program, args)) = command.split_first() {
                // One that does not start is tried again like one that crashes.
                let _ = os::launch_free(program.as_ref(), args);
            }
        });
    }

    fn with_power(&self, status: &Status) -> Value {
        let mut value = serde_json::to_value(status).unwrap_or_default();
        value["power"] = json!(self.powered);
        value
    }

    fn show(&mut self) {
        let t = now().boot_ms;
        if t < self.show_at {
            return;
        }
        self.show_at = t + SHOW_EVERY_MS;
        let status = self.recorder.status();
        // Paused, or waiting for an answer after a long sleep, nothing would be
        // lost by sleeping.
        let idle = matches!(status.state, State::Paused | State::Asking);
        if self.needed.replace(!idle) != Some(!idle) {
            let _ = self.stay_awake.send(!idle);
        }
        self.server.show_all(&self.with_power(&status));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_night_is_taken_for_sleep_whatever_the_recorder_was_doing() {
        let dir = tempfile::tempdir().unwrap();
        let limits = Limits::default();
        let t = from_iso("2026-12-20T05:30:00.000Z").unwrap();
        let why = |open_gap: &str, seen: Option<i64>, later_ms: i64| {
            let json = format!(
                r#"{{"version":1,"state":"recording","durationMs":1,{open_gap}
                    "soundUntil":"2026-12-20T05:30:00.000Z","gaps":[],"audio":[]}}"#
            );
            std::fs::write(dir.path().join(session::FILE), json).unwrap();
            let now = Now {
                boot_ms: 0,
                wall_ms: t + later_ms,
            };
            why_it_stopped(dir.path(), &limits, seen, now)
        };
        let waiting = r#""openGap":{"atMs":1,"reason":"microphone",
            "since":"2026-12-20T05:30:00.000Z"},"#;
        let (minute, night) = (60_000, 8 * 3_600_000);
        for open_gap in ["", waiting] {
            assert_eq!(why(open_gap, None, minute), Reason::Recorder);
            assert_eq!(why(open_gap, None, night), Reason::Sleep);
            // The app knows better: it saw it alive a moment ago, waiting for a
            // microphone for an hour.
            let seen = |before: i64| Some(t + night - before);
            assert_eq!(why(open_gap, seen(minute), night), Reason::Recorder);
            assert_eq!(why(open_gap, seen(night), night), Reason::Sleep);
        }
    }
}
