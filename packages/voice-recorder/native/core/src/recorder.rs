//! A recording: the microphone's samples in, a session folder out.
//!
//! The platform runs one loop, several times a second, on a thread of its own.
//! **None of this may be called from the microphone's callback:** every call,
//! [`Recorder::push`] too, may write to the disk and wait for it. The callback
//! only stamps the sound and puts it into a buffer of ten seconds or more, which
//! the loop empties:
//!
//! 1. [`Recorder::push`] every piece of sound that is ready, with the number of
//!    the [`Command::Open`] its stream came from, stamped with the time **its
//!    last sample was captured**. Each stream's pieces come in the order they
//!    were captured. While two streams are open, push what is ready of the older
//!    one first, then of the newer one; what both heard is recorded once.
//! 2. [`Recorder::event`] whatever happened meanwhile.
//! 3. [`Recorder::poll`], then do the commands, and run the [`SyncJob`] on this
//!    thread or, better, on another one: a slow disk must not hold up the sound.
//!
//! When the loop was held up, the sound that waited comes first, or the time
//! without a call is taken for sleep.
//!
//! The loop ends at [`Command::Finished`], which comes only when everything is on
//! disk, however long a full or missing disk makes that take. A program that the
//! system is ending sends [`Event::SystemEnding`] and goes on with the loop for as
//! long as it is let: `Finished` then comes after three seconds at the latest,
//! and says whether it is `complete`.
//!
//! A live recorder holds the folder: a second one, and a recovery, fail with
//! [`Error::InUse`] until it has finished, is dropped, or its process is gone.
//! Elsewhere than on an iPhone that is a lock on a file, so it also keeps other
//! programs out.
//!
//! What a sudden end costs: the program alone, half a second (one page); the
//! power, what came after the last sync, four to five seconds.

use std::fs;
use std::io::SeekFrom;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use crate::clock::{Now, from_iso, to_iso};
use crate::disk::{Disk, Handle, Lock, Real};
use crate::formats::RATES;
use crate::machine::{
    ClosedBreak, Command, Event, Limits, Machine, Notice, Pick, Platform, Saved, Take, is_rest,
};
use crate::mixer::Mixer;
pub use crate::mixer::Pcm;
use crate::opus_file::OpusWriter;
use crate::resample::Resampler;
use crate::session::{self, Device, FinishReason, Gap, OpenGap, Reason, Session, Sound, State};
use crate::speech::SpeechDetector;
use crate::{Error, PER_MS, RATE, Result};

/// Time between two syncs. With the half second a page waits and the sync's
/// own time this stays within the five seconds a power cut may cost.
const SYNC_EVERY_MS: i64 = 4_000;
/// The same while something is being missed and nothing changes.
const SIGN_OF_LIFE_MS: i64 = 60_000;
/// How long a failed write waits before the next try.
const RETRY_MS: i64 = 500;
/// Encoded sound kept while the disk does not take it: about a quarter hour.
const MAX_HELD: usize = 4 << 20;
/// How long writing may fail before the person hears of it, and how often they
/// hear it again.
const WARN_AFTER_MS: i64 = 3_000;
const WARN_AGAIN_MS: i64 = 60_000;
/// A job that has not come back for this long counts as failing.
const HUNG_AFTER_MS: i64 = 10_000;
/// This much waiting sound is worth a word at once: some fifteen seconds.
const MUCH_HELD: usize = 1 << 16;
/// How long the end waits for a bad disk once the system is ending the program.
const ENDING_MS: i64 = 3_000;

#[derive(Debug, Clone)]
pub struct Options {
    pub platform: Platform,
    /// The microphone the person chose. `None` follows the system's default.
    pub microphone: Option<String>,
    /// Opus effort: 10 on a computer, 5 on a phone.
    pub complexity: i32,
    pub limits: Limits,
}

/// What to do after a [`Recorder::poll`].
#[must_use]
#[derive(Default)]
pub struct Step {
    pub commands: Vec<Command>,
    pub sync: Option<SyncJob>,
}

/// What the screen shows while recording.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// `finished` while the last of it is still being saved: see `saving`.
    pub state: State,
    /// The recording has ended, but not all of it is on disk yet. The program
    /// must not go before [`Command::Finished`].
    pub saving: bool,
    pub duration_ms: u64,
    /// The loudest sample since the last question, 0 to 1.
    pub level: f32,
    /// The microphone gives nothing but zeros.
    pub no_sound: bool,
    /// While it does: the microphones a person may pick in its place, and the one
    /// that was picked (see [`Event::Pick`]).
    pub others: Vec<Device>,
    pub pick: Option<Pick>,
    pub microphone: Option<Device>,
    pub open_gap: Option<OpenGap>,
    pub confirm_from_ms: Option<u64>,
    /// Everything the person was told that is still true.
    pub notices: Vec<Notice>,
}

#[derive(Default)]
struct Shared {
    /// The newest `session.json` that is on disk.
    done: AtomicU64,
    busy: AtomicBool,
    failed: AtomicBool,
}

/// Puts the sound so far and `session.json` safely on disk. May run anywhere;
/// the recorder hands out the next one only when this one is gone.
pub struct SyncJob {
    sound: Sync,
    json: Vec<u8>,
    number: u64,
    dir: PathBuf,
    disk: Arc<dyn Disk>,
    lock: Option<Arc<Lock>>,
    shared: Arc<Shared>,
}

enum Sync {
    /// The file still being written.
    Running(Box<dyn Handle>),
    /// The file that is complete, and the cut a person asked for, with the
    /// `session.json` that lets a recovery finish it.
    Last(PathBuf, Option<Cut>),
}

struct Cut {
    sounds: Vec<Sound>,
    keep: u64,
    json: Vec<u8>,
}

impl SyncJob {
    /// The recorder sees by itself that a job failed or was dropped. It tells
    /// the person and tries again.
    pub fn run(self) -> Result<()> {
        match &self.sound {
            Sync::Running(sound) => sound.sync()?,
            Sync::Last(path, cut) => {
                self.disk.open(path)?.sync()?;
                if let Some(cut) = cut {
                    session::write(&*self.disk, &self.dir, &cut.json)?;
                    session::cut(&*self.disk, &self.dir, &cut.sounds, cut.keep)?;
                }
            }
        }
        session::write(&*self.disk, &self.dir, &self.json)?;
        self.shared.done.store(self.number, Ordering::Release);
        Ok(())
    }
}

impl Drop for SyncJob {
    fn drop(&mut self) {
        if self.shared.done.load(Ordering::Acquire) != self.number {
            self.shared.failed.store(true, Ordering::Release);
        }
        // First the folder, so that it is free when `Finished` says so.
        self.lock = None;
        self.shared.busy.store(false, Ordering::Release);
    }
}

/// The sound file being written. Bytes the disk refuses wait here.
struct SoundFile {
    /// `None` once the recording has ended and everything is written.
    file: Option<Box<dyn Handle>>,
    len: u64,
    held: Vec<u8>,
    retry_at: Option<i64>,
    failing_since: Option<i64>,
}

impl SoundFile {
    /// `true` when nothing waits any more.
    fn write(&mut self, now: Now) -> bool {
        if self.held.is_empty() {
            return true;
        }
        if self.retry_at.is_some_and(|t| now.boot_ms < t) {
            return false;
        }
        let Some(file) = &mut self.file else {
            return true;
        };
        // From the last good byte: a failed write may have left some behind.
        let done = file
            .seek(SeekFrom::Start(self.len))
            .and_then(|_| file.write_all(&self.held));
        match done {
            Ok(()) => {
                self.len += self.held.len() as u64;
                self.held.clear();
                self.held.shrink_to(1 << 16);
                self.retry_at = None;
                self.failing_since = None;
                true
            }
            Err(_) => {
                self.retry_at = Some(now.boot_ms + RETRY_MS);
                self.failing_since.get_or_insert(now.boot_ms);
                false
            }
        }
    }
}

/// Sound from one opened microphone, until it ends or changes its format.
struct Stream {
    rate: u32,
    channels: u16,
    mixer: Mixer,
    resampler: Resampler,
    /// The note position it began at, and the break count then.
    from: u64,
    breaks: u64,
    /// Frames of zeros that are sound only if more sound follows.
    waiting: usize,
}

pub struct Recorder {
    dir: PathBuf,
    disk: Arc<dyn Disk>,
    /// `None` once the recording is done.
    lock: Option<Arc<Lock>>,
    machine: Machine,
    writer: OpusWriter,
    file: SoundFile,
    /// Finished sound files, and the number of the one being written.
    sounds: Vec<Sound>,
    number: u32,
    /// Samples in the finished ones.
    before: u64,
    stream: Option<Stream>,
    speech: SpeechDetector,
    mono: Vec<f32>,
    out: Vec<f32>,
    peak: f32,

    /// The wall clock at the first sound, once there is one.
    started_ms: i64,
    started: bool,
    unknown: serde_json::Map<String, serde_json::Value>,

    shared: Arc<Shared>,
    /// Counts the versions of `session.json`.
    made: u64,
    /// What the newest one says, without the times that always run.
    said: Option<Session>,
    /// How much sound the last job covers, and when the next one is due.
    synced: u64,
    sync_at: i64,
    retry_at: i64,
    /// When the job that is out was handed over.
    out_since: i64,
    /// Since when jobs have failed, and whether the encoder refuses.
    failing_since: Option<i64>,
    encoder_fails: bool,
    warned_at: Option<i64>,
    ending: Option<Ending>,
    pending: Vec<Command>,
}

struct Ending {
    reason: FinishReason,
    /// Only when the system is ending the program.
    give_up_at: Option<i64>,
    /// The version of `session.json` that ends it.
    version: Option<u64>,
    told: bool,
}

impl Recorder {
    /// Begins a recording in a folder that holds none yet. The microphone is
    /// asked for by the first [`Recorder::poll`].
    pub fn start(dir: &Path, options: &Options, now: Now) -> Result<Self> {
        Self::start_on(Arc::new(Real), dir, options, now)
    }

    fn start_on(disk: Arc<dyn Disk>, dir: &Path, options: &Options, now: Now) -> Result<Self> {
        fs::create_dir_all(dir)?;
        let lock = Lock::take(dir)?;
        let opened = session::open(dir)?;
        if opened.session.is_some() || opened.next != 1 {
            return Err(Error::Closed);
        }
        let machine = Machine::start(
            options.limits.clone(),
            options.platform,
            options.microphone.clone(),
            now,
        );
        Self::begin((disk, lock), dir, options, machine, (Vec::new(), 1), now)
    }

    /// Goes on in a folder whose recorder died, in a new sound file. The time
    /// since its last sound becomes a break with the reason `why`. After a long
    /// sleep of a computer it asks first, as a recorder that lived through it
    /// would. [`Error::Closed`] for a folder that is finished, [`Error::InUse`]
    /// while another recorder is alive in it, [`Error::Locked`] while another
    /// program holds one of its files: then try again.
    pub fn resume(dir: &Path, options: &Options, why: Reason, now: Now) -> Result<Self> {
        Self::resume_seen(dir, options, why, None, now)
    }

    /// The same for one that somebody heard of: `seen` is the wall clock then.
    /// Without it only its last write to `session.json` says that it was alive.
    pub fn resume_seen(
        dir: &Path,
        options: &Options,
        why: Reason,
        seen: Option<i64>,
        now: Now,
    ) -> Result<Self> {
        let lock = Lock::take(dir)?;
        let opened = session::open(dir)?;
        let sounds: Vec<Sound> = opened
            .sounds
            .into_iter()
            .filter(|s| s.samples > 0)
            .collect();
        let samples: u64 = sounds.iter().map(|s| s.samples).sum();
        let duration_ms = samples / PER_MS;
        let mut session = match opened.session {
            Some(s) if s.state == State::Finished || s.version > session::VERSION => {
                return Err(Error::Closed);
            }
            s => s.unwrap_or_default(),
        };
        // Sound behind a break that is called open: it went on, and died before
        // it could say so.
        let went_on = (session.open_gap).take_if(|g| duration_ms > g.at_ms);
        if let Some(gap) = went_on {
            session.state = State::Recording;
            let missed = session::missed_in(dir, &sounds, duration_ms, &gap);
            // What is written down from before the sound behind it is not counted again.
            if let Some(since) = from_iso(&gap.since) {
                let length_ms = missed.as_ref().map_or(0, |g| g.length_ms as i64);
                session.sound_until = Some(to_iso(since + length_ms));
                session.duration_ms = gap.at_ms;
            }
            session.gaps.extend(missed);
        }
        // The file says which time belonged to which place; what was recorded
        // since then, or lost since then, moves it.
        let last_wall = session
            .sound_until
            .as_deref()
            .and_then(from_iso)
            .map(|t| t + duration_ms as i64 - session.duration_ms as i64)
            .or_else(|| session::last_written(dir, &sounds))
            .map_or(now.wall_ms, |t| t.min(now.wall_ms));
        let at_wall = |wall_ms: i64| now.earlier((now.wall_ms - wall_ms).max(0));
        let alive = seen.or_else(|| session::written(dir, session::FILE));
        let saved = Saved {
            samples,
            state: session.state,
            gaps: session
                .gaps
                .iter()
                .map(|g| ClosedBreak {
                    at: (g.at_ms * PER_MS).min(samples),
                    length_ms: g.length_ms,
                    reason: g.reason.clone(),
                })
                .collect(),
            open: session
                .open_gap
                .as_ref()
                .and_then(|g| Some((g.reason.clone(), at_wall(from_iso(&g.since)?)))),
            last_sound: at_wall(last_wall),
            why,
            alive: at_wall(alive.unwrap_or(last_wall)),
            confirm_from: session.confirm_from_ms.map(|ms| (ms * PER_MS).min(samples)),
        };
        let machine = Machine::resume(
            options.limits.clone(),
            options.platform,
            options.microphone.clone(),
            saved,
            now,
        );
        let mut recorder = Self::begin(
            (Arc::new(Real), lock),
            dir,
            options,
            machine,
            (sounds, opened.next),
            now,
        )?;
        recorder.started_ms = from_iso(&session.started_at)
            .filter(|t| *t > 0)
            .unwrap_or(last_wall - duration_ms as i64);
        recorder.started = true;
        recorder.unknown = session.unknown;
        Ok(recorder)
    }

    fn begin(
        (disk, lock): (Arc<dyn Disk>, Lock),
        dir: &Path,
        options: &Options,
        machine: Machine,
        (sounds, number): (Vec<Sound>, u32),
        now: Now,
    ) -> Result<Self> {
        let path = dir.join(session::file_name(number));
        if let Some(audio) = path.parent() {
            fs::create_dir_all(audio)?;
        }
        // Never over a file that is there.
        let mut file = disk.create(&path, true)?;
        let mut writer = OpusWriter::new(number, options.complexity)?;
        file.write_all(&writer.out)?;
        let file = SoundFile {
            file: Some(file),
            len: writer.out.len() as u64,
            held: Vec::new(),
            retry_at: None,
            failing_since: None,
        };
        writer.out.clear();
        session::sync_dir(path.parent());
        Ok(Self {
            dir: dir.to_owned(),
            disk,
            lock: Some(Arc::new(lock)),
            machine,
            writer,
            file,
            before: sounds.iter().map(|s| s.samples).sum(),
            sounds,
            number,
            stream: None,
            speech: SpeechDetector::default(),
            mono: Vec::new(),
            out: Vec::new(),
            peak: 0.0,
            started_ms: now.wall_ms,
            started: false,
            unknown: serde_json::Map::new(),
            shared: Arc::default(),
            made: 0,
            said: None,
            synced: 0,
            sync_at: now.boot_ms,
            retry_at: now.boot_ms,
            out_since: now.boot_ms,
            failing_since: None,
            encoder_fails: false,
            warned_at: None,
            ending: None,
            pending: Vec::new(),
        })
    }

    /// Takes a piece of sound of the stream `number`, whose last sample was
    /// captured at `at`. Any rate, any number of channels, and both may change
    /// from piece to piece. Push every stream that is open: what is not to be
    /// recorded is left out here.
    ///
    /// May write to the disk: not for the microphone's callback.
    pub fn push(&mut self, number: u64, pcm: Pcm<'_>, rate: u32, channels: u16, at: Now) {
        let frames = pcm.len() / usize::from(channels.max(1));
        if frames == 0 || !RATES.contains(&rate) || self.ending.is_some() {
            return;
        }
        let length_ms = (frames as u64 * 1000).div_ceil(u64::from(rate)) as i64;
        let take = self.machine.sound(number, at, length_ms, pcm.is_silent());
        self.end_stream_if(|s, breaks| {
            s.breaks != breaks || s.rate != rate || s.channels != channels
        });
        let skip_ms = match take {
            Take::Yes { skip_ms } => skip_ms,
            Take::Wait => {
                if let Some(stream) = &mut self.stream {
                    stream.waiting += frames;
                }
                return;
            }
            Take::No => return,
        };
        let skip = (skip_ms as u64 * u64::from(rate) / 1000) as usize;
        let pcm = pcm.after(skip.min(frames) * usize::from(channels.max(1)));
        if !self.started {
            self.started = true;
            self.started_ms = at.earlier(length_ms).wall_ms;
        }
        let breaks = self.machine.breaks();
        let from = self.machine.samples();
        let stream = self.stream.get_or_insert_with(|| Stream {
            rate,
            channels,
            mixer: Mixer::new(usize::from(channels)),
            resampler: Resampler::new(rate, RATE),
            from,
            breaks,
            waiting: 0,
        });
        self.mono.clear();
        // Zeros that turned out to be silence and not a microphone taken away.
        self.mono.resize(std::mem::take(&mut stream.waiting), 0.0);
        stream.mixer.push(pcm, &mut self.mono);
        let peak = self.mono.iter().fold(0f32, |m, v| m.max(v.abs()));
        self.peak = self.peak.max(peak);
        stream.resampler.push(&self.mono, &mut self.out);
        let samples = stream.from + stream.resampler.total();
        let speech = self.speech.push(&self.out);
        self.encode();
        self.machine.recorded(at, samples, peak == 0.0, speech);
        self.write(at);
    }

    /// Tells what happened. Hand over the sound that came before it first.
    pub fn event(&mut self, event: Event, now: Now) {
        let system = event == Event::SystemEnding;
        if self.ending.is_none() {
            self.machine.event(event, now);
            self.after();
        }
        if let Some(e) = self.ending.as_mut().filter(|_| system) {
            e.give_up_at.get_or_insert(now.boot_ms + ENDING_MS);
        }
    }

    /// Moves time on and returns what to do.
    pub fn poll(&mut self, now: Now) -> Step {
        if self.ending.is_none() {
            self.machine.poll(now);
        }
        self.after();
        self.write(now);
        if self.shared.failed.swap(false, Ordering::AcqRel) {
            self.failing_since.get_or_insert(now.boot_ms);
            self.said = None;
            self.retry_at = now.boot_ms + RETRY_MS;
        }
        let idle = !self.shared.busy.load(Ordering::Acquire) && now.boot_ms >= self.retry_at;
        let sync = if !idle {
            None
        } else if self.ending.is_some() {
            self.last_job()
        } else {
            self.next_job(now)
        };
        if sync.is_some() {
            self.out_since = now.boot_ms;
            self.shared.busy.store(true, Ordering::Release);
        }
        let done = self.shared.done.load(Ordering::Acquire);
        if done == self.made {
            self.failing_since = None;
        }
        self.warn(now);
        if let Some(e) = self.ending.as_mut().filter(|e| !e.told) {
            let idle = !self.shared.busy.load(Ordering::Acquire);
            let complete = idle && e.version == Some(done);
            if complete || e.give_up_at.is_some_and(|t| now.boot_ms >= t) {
                e.told = true;
                // Now the folder may be moved, deleted or recovered.
                self.lock = None;
                self.pending.push(Command::Finished {
                    reason: e.reason,
                    complete,
                });
            }
        }
        Step {
            commands: std::mem::take(&mut self.pending),
            sync,
        }
    }

    /// See [`Machine::was_to_end`].
    pub fn was_to_end(&mut self) {
        self.machine.was_to_end();
    }

    /// See [`Machine::chosen`].
    #[must_use]
    pub fn chosen(&self) -> Option<&str> {
        self.machine.chosen()
    }

    pub fn status(&mut self) -> Status {
        let mut notices = self.machine.standing();
        if self.warned_at.is_some() {
            notices.push(Notice::CannotWrite);
        }
        Status {
            state: self.machine.state(),
            saving: self.ending.as_ref().is_some_and(|e| !e.told),
            notices,
            duration_ms: self.machine.samples() / PER_MS,
            level: std::mem::take(&mut self.peak).min(1.0),
            no_sound: self.machine.no_sound(),
            others: self.machine.others(),
            pick: self.machine.pick().cloned(),
            microphone: self.machine.device().cloned(),
            open_gap: self.open_gap(),
            confirm_from_ms: self.machine.confirm_from_ms(),
        }
    }

    // ---- inside -----------------------------------------------------------

    fn encode(&mut self) {
        // libopus refuses only wrong arguments, and these never change. Should it
        // happen all the same, the person has to know.
        self.encoder_fails = self.writer.push(&self.out).is_err();
        self.out.clear();
        self.file.held.append(&mut self.writer.out);
    }

    fn end_stream_if(&mut self, ended: impl Fn(&Stream, u64) -> bool) {
        let breaks = self.machine.breaks();
        if let Some(mut stream) = self.stream.take_if(|s| ended(s, breaks)) {
            // The last samples are still inside the rate change.
            stream.resampler.finish(&mut self.out);
            self.encode();
            // A break may last for hours, so nothing waits for a full page.
            self.writer.flush();
            self.file.held.append(&mut self.writer.out);
        }
    }

    /// What follows from a change of the machine.
    fn after(&mut self) {
        self.end_stream_if(|s, breaks| s.breaks != breaks);
        self.pending.extend(self.machine.take_commands());
        if let (Some(reason), None) = (self.machine.finished(), &self.ending) {
            self.encoder_fails |= self.writer.finish().is_err();
            self.file.held.append(&mut self.writer.out);
            self.ending = Some(Ending {
                reason,
                give_up_at: None,
                version: None,
                told: false,
            });
        }
    }

    fn write(&mut self, now: Now) {
        if !self.file.write(now) && self.file.held.len() > MAX_HELD && self.ending.is_none() {
            self.machine.finish(FinishReason::Disk);
            self.after();
        }
    }

    /// Tells that the disk does not take the sound, once that is more than a
    /// scanner holding a file for a moment, and again while it lasts.
    fn warn(&mut self, now: Now) {
        let over = |since: Option<i64>| since.is_some_and(|t| now.boot_ms - t >= WARN_AFTER_MS);
        let urgent = self.file.failing_since.is_some() && self.file.held.len() > MUCH_HELD;
        // A disk that neither works nor fails: the job is out and stays out.
        let hung = self.shared.busy.load(Ordering::Acquire)
            && now.boot_ms - self.out_since >= HUNG_AFTER_MS;
        let bad = self.encoder_fails
            || urgent
            || hung
            || over(self.file.failing_since)
            || over(self.failing_since);
        if !bad {
            self.warned_at = None;
        } else if self
            .warned_at
            .is_none_or(|t| now.boot_ms - t >= WARN_AGAIN_MS)
        {
            self.warned_at = Some(now.boot_ms);
            self.pending.push(Command::Notify {
                notice: Notice::CannotWrite,
            });
        }
    }

    /// A job when it is time for one, or at once when more than the length of
    /// the recording changed.
    fn next_job(&mut self, now: Now) -> Option<SyncJob> {
        let session = self.session();
        let said = Session {
            duration_ms: 0,
            sound_until: None,
            audio: Vec::new(),
            ..session.clone()
        };
        let changed = self.said.as_ref() != Some(&said);
        let due = now.boot_ms >= self.sync_at && self.synced != self.file.len;
        let misses = (session.open_gap.as_ref()).is_some_and(|g| !is_rest(&g.reason));
        let lives = misses && now.boot_ms >= self.sync_at - SYNC_EVERY_MS + SIGN_OF_LIFE_MS;
        if !changed && !due && !lives {
            return None;
        }
        let Some(sound) = self.file.file.as_ref().and_then(|f| f.twin().ok()) else {
            self.shared.failed.store(true, Ordering::Release);
            return None;
        };
        self.said = Some(said);
        self.synced = self.file.len;
        self.sync_at = now.boot_ms + SYNC_EVERY_MS;
        self.made += 1;
        Some(self.job(Sync::Running(sound), &session))
    }

    /// The job that ends the recording, until it has worked.
    fn last_job(&mut self) -> Option<SyncJob> {
        let version = self.ending.as_ref().and_then(|e| e.version);
        let done = self.shared.done.load(Ordering::Acquire);
        if !self.file.held.is_empty() || version == Some(done) {
            return None;
        }
        // Windows does not replace a file that is open here.
        self.file.file = None;
        if version.is_none() {
            self.made += 1;
        }
        if let Some(e) = &mut self.ending {
            e.version = Some(self.made);
        }
        let mut session = self.session();
        let mut cut = None;
        if let Some(keep) = self.machine.cut() {
            let mut sounds = self.sounds.clone();
            sounds.push(Sound {
                number: self.number,
                samples: self.writer.samples(),
            });
            session.audio = session::pieces(&session::shortened(&sounds, keep));
            let marked = Session {
                cut_at_sample: Some(keep),
                ..session.clone()
            };
            cut = Some(Cut {
                sounds,
                keep,
                json: to_json(&marked),
            });
        }
        let path = self.dir.join(session::file_name(self.number));
        Some(self.job(Sync::Last(path, cut), &session))
    }

    fn job(&self, sound: Sync, session: &Session) -> SyncJob {
        SyncJob {
            sound,
            json: to_json(session),
            number: self.made,
            dir: self.dir.clone(),
            disk: Arc::clone(&self.disk),
            lock: self.lock.clone(),
            shared: Arc::clone(&self.shared),
        }
    }

    fn open_gap(&self) -> Option<OpenGap> {
        self.machine.open_break().map(|b| OpenGap {
            at_ms: b.at / PER_MS,
            reason: b.reason.clone(),
            since: to_iso(b.since.wall_ms),
        })
    }

    fn session(&self) -> Session {
        let samples = self.machine.samples();
        let mut sounds = self.sounds.clone();
        sounds.push(Sound {
            number: self.number,
            samples: samples.saturating_sub(self.before),
        });
        Session {
            version: session::VERSION,
            state: self.machine.state(),
            started_at: to_iso(self.started_ms),
            duration_ms: samples / PER_MS,
            sound_until: Some(to_iso(
                (self.machine.last_sound()).map_or(self.started_ms, |t| t.wall_ms),
            )),
            microphone: self.machine.device().cloned(),
            gaps: self
                .machine
                .gaps()
                .iter()
                .map(|g| Gap {
                    at_ms: g.at / PER_MS,
                    length_ms: g.length_ms,
                    reason: g.reason.clone(),
                })
                .collect(),
            open_gap: self.open_gap(),
            audio: session::pieces(&sounds),
            confirm_from_ms: self.machine.confirm_from_ms(),
            finish_reason: self.machine.finished(),
            cut_at_sample: None,
            unknown: self.unknown.clone(),
        }
    }
}

fn to_json(session: &Session) -> Vec<u8> {
    // Plain numbers, text and lists: there is nothing that could fail.
    serde_json::to_vec_pretty(session).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::fs::File;
    use std::io::{self, Seek, Write};
    use std::sync::{Mutex, MutexGuard};

    fn at(t: i64) -> Now {
        Now {
            boot_ms: t,
            wall_ms: t,
        }
    }

    /// Real files on a disk that can be full, and that remembers what would be
    /// left of them after a power cut: only what was synced.
    #[derive(Default)]
    struct Worse(Mutex<Left>);

    #[derive(Default)]
    struct Left {
        safe: HashMap<PathBuf, Vec<u8>>,
        /// Bytes it still takes before it refuses.
        room: Option<usize>,
    }

    struct WorseFile {
        file: File,
        path: PathBuf,
        disk: Arc<Worse>,
    }

    struct OnWorse(Arc<Worse>);

    impl Worse {
        fn left(&self) -> MutexGuard<'_, Left> {
            self.0.lock().unwrap()
        }

        fn power_cut(&self, from: &Path) -> tempfile::TempDir {
            let dir = tempfile::tempdir().unwrap();
            fs::create_dir(dir.path().join("audio")).unwrap();
            for (path, bytes) in &self.left().safe {
                let name = path.strip_prefix(from).unwrap();
                fs::write(dir.path().join(name), bytes).unwrap();
            }
            dir
        }
    }

    impl Write for WorseFile {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            let mut left = self.disk.left();
            let n = left.room.map_or(buf.len(), |r| r.min(buf.len()));
            if n == 0 && !buf.is_empty() {
                return Err(io::ErrorKind::StorageFull.into());
            }
            if let Some(room) = &mut left.room {
                *room -= n;
            }
            self.file.write(&buf[..n])
        }

        fn flush(&mut self) -> io::Result<()> {
            self.file.flush()
        }
    }

    impl Seek for WorseFile {
        fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
            self.file.seek(to)
        }
    }

    impl Handle for WorseFile {
        fn sync(&self) -> io::Result<()> {
            let bytes = fs::read(&self.path)?;
            self.disk.left().safe.insert(self.path.clone(), bytes);
            Ok(())
        }

        fn twin(&self) -> io::Result<Box<dyn Handle>> {
            Ok(Box::new(WorseFile {
                file: self.file.try_clone()?,
                path: self.path.clone(),
                disk: Arc::clone(&self.disk),
            }))
        }
    }

    impl OnWorse {
        fn file(&self, path: &Path, options: &mut fs::OpenOptions) -> io::Result<Box<dyn Handle>> {
            Ok(Box::new(WorseFile {
                file: options.write(true).open(path)?,
                path: path.to_owned(),
                disk: Arc::clone(&self.0),
            }))
        }
    }

    impl Disk for OnWorse {
        fn create(&self, path: &Path, new: bool) -> io::Result<Box<dyn Handle>> {
            let mut options = fs::OpenOptions::new();
            options.create(true).create_new(new).truncate(!new);
            self.file(path, &mut options)
        }

        fn open(&self, path: &Path) -> io::Result<Box<dyn Handle>> {
            self.file(path, &mut fs::OpenOptions::new())
        }

        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            fs::rename(from, to)?;
            let mut left = self.0.left();
            // The new name on whatever of the old file is safe, perhaps nothing.
            let bytes = left.safe.remove(from).unwrap_or_default();
            left.safe.insert(to.to_owned(), bytes);
            Ok(())
        }
    }

    struct Run {
        rec: Recorder,
        disk: Arc<Worse>,
        dir: tempfile::TempDir,
        t: i64,
        number: u64,
        warned: Vec<i64>,
        done: Option<(FinishReason, bool)>,
    }

    impl Run {
        fn new() -> Self {
            let options = Options {
                platform: Platform::Computer,
                microphone: None,
                complexity: 0,
                limits: Limits::default(),
            };
            let dir = tempfile::tempdir().unwrap();
            let disk = Arc::new(Worse::default());
            let on = Arc::new(OnWorse(Arc::clone(&disk)));
            Run {
                rec: Recorder::start_on(on, dir.path(), &options, at(0)).unwrap(),
                disk,
                dir,
                t: 0,
                number: 1,
                warned: vec![],
                done: None,
            }
        }

        fn record(&mut self, tenths: usize) {
            for _ in 0..tenths {
                let x: Vec<f32> = (0..4_800)
                    .map(|i| (((self.t * 48 + i) as f32) * 0.05).sin() * 0.3)
                    .collect();
                self.t += 100;
                self.rec
                    .push(self.number, Pcm::F32(&x), RATE, 1, at(self.t));
                self.poll();
            }
        }

        fn wait(&mut self, tenths: usize) {
            for _ in 0..tenths {
                self.t += 100;
                self.poll();
            }
        }

        fn event(&mut self, event: Event) {
            self.rec.event(event, at(self.t));
            self.poll();
        }

        fn finish(&mut self) {
            self.event(Event::Finish {
                reason: FinishReason::Person,
            });
        }

        fn poll(&mut self) {
            let step = self.rec.poll(at(self.t));
            for c in step.commands {
                match c {
                    Command::Notify {
                        notice: Notice::CannotWrite,
                    } => self.warned.push(self.t),
                    Command::Open { number, .. } => self.number = number,
                    Command::Finished { reason, complete } => {
                        assert_eq!(self.done.replace((reason, complete)), None);
                    }
                    _ => {}
                }
            }
            if let Some(job) = step.sync {
                let _ = job.run();
            }
        }

        fn room(&self, bytes: Option<usize>) {
            self.disk.left().room = bytes;
        }

        fn sound(&self) -> Vec<u8> {
            fs::read(self.dir.path().join("audio/0001.opus")).unwrap()
        }
    }

    const PERSON: (FinishReason, bool) = (FinishReason::Person, true);

    #[test]
    fn a_power_cut_leaves_all_but_the_last_seconds() {
        let mut run = Run::new();
        for _ in 0..30 {
            run.record(9);
            let left = run.disk.power_cut(run.dir.path());
            let s = session::recover(left.path()).unwrap();
            assert!(run.t - (s.duration_ms as i64) < 5_000, "{}", run.t);
            assert!(s.started_at.starts_with("1970-01-01T00:00:00"));
        }
    }

    #[test]
    fn a_power_cut_right_after_a_pause_finds_the_pause() {
        let mut run = Run::new();
        run.record(13);
        run.event(Event::Pause);
        let left = run.disk.power_cut(run.dir.path());
        let s = session::read(left.path()).unwrap().unwrap();
        assert_eq!(s.state, State::Paused);
        assert_eq!(s.open_gap.unwrap().at_ms, 1_300);
        assert!(session::recover(left.path()).unwrap().duration_ms > 1_270);
    }

    #[test]
    fn a_crash_during_a_pause_costs_next_to_nothing() {
        // Also when the pause came in the middle of a page.
        let mut run = Run::new();
        run.record(13);
        run.rec.event(Event::Pause, at(run.t));
        let step = run.rec.poll(at(run.t));
        drop(step);
        drop(run.rec);
        let s = session::recover(run.dir.path()).unwrap();
        assert!(s.duration_ms > 1_270, "{}", s.duration_ms);
    }

    #[test]
    fn what_is_called_finished_survives_a_power_cut() {
        let mut run = Run::new();
        run.record(83);
        run.event(Event::Interrupted {
            reason: Reason::Call,
        });
        run.wait(6_001);
        run.event(Event::InterruptionEnded);
        run.record(37);
        run.finish();
        run.wait(1);
        assert_eq!(run.done, Some(PERSON));
        let left = run.disk.power_cut(run.dir.path());
        let s = session::read(left.path()).unwrap().unwrap();
        assert_eq!((s.state, s.duration_ms), (State::Finished, 12_000));
        assert_eq!(session::recover(left.path()).unwrap(), s);
    }

    #[test]
    fn a_discarded_part_stays_discarded_after_a_power_cut() {
        let mut run = Run::new();
        run.record(83);
        run.event(Event::Interrupted {
            reason: Reason::Call,
        });
        run.wait(6_001);
        run.event(Event::InterruptionEnded);
        run.record(370);
        run.event(Event::DiscardAndFinish {
            confirm_from_ms: 8_300,
        });
        run.wait(1);
        assert_eq!(run.done, Some(PERSON));
        let left = run.disk.power_cut(run.dir.path());
        assert_eq!(session::recover(left.path()).unwrap().duration_ms, 8_300);
    }

    #[test]
    fn writes_that_fail_half_way_leave_no_trace() {
        let mut good = Run::new();
        good.record(200);
        good.finish();
        good.wait(1);
        for half in [1, 700, 1_500, 2_047] {
            let mut run = Run::new();
            run.record(50);
            run.room(Some(half));
            run.record(70);
            run.room(None);
            run.record(80);
            run.finish();
            run.wait(1);
            assert_eq!(run.done, Some(PERSON));
            assert!(run.sound() == good.sound(), "after {half} bytes");
        }
    }

    #[test]
    fn it_is_not_finished_before_it_is_on_disk_however_long_that_takes() {
        let mut run = Run::new();
        run.record(50);
        run.room(Some(0));
        run.record(3_000);
        run.finish();
        run.wait(20 * 600);
        assert_eq!(run.done, None);
        let status = run.rec.status();
        assert!(status.saving && status.state == State::Finished);
        assert_eq!(status.notices, [Notice::CannotWrite]);
        // First after some seconds, then every minute, 25 minutes long.
        assert!((7_000..=9_000).contains(&run.warned[0]), "{:?}", run.warned);
        assert!((24..=26).contains(&run.warned.len()));
        assert!(run.warned.windows(2).all(|w| w[1] - w[0] == WARN_AGAIN_MS));
        assert!(matches!(
            session::recover(run.dir.path()),
            Err(Error::InUse)
        ));
        run.room(None);
        run.wait(20);
        assert_eq!(run.done, Some(PERSON));
        let status = run.rec.status();
        assert!(!status.saving && status.notices.is_empty());
        let s = session::recover(run.dir.path()).unwrap();
        assert_eq!((s.state, s.duration_ms), (State::Finished, 305_000));
    }

    #[test]
    fn it_is_not_complete_while_the_last_job_is_still_out() {
        let mut run = Run::new();
        run.record(100);
        run.wait(1);
        run.rec.event(
            Event::Finish {
                reason: FinishReason::Person,
            },
            at(run.t),
        );
        let mut out = None;
        let mut look = |run: &mut Run, times: i64| {
            let mut done = vec![];
            for _ in 0..times {
                run.t += 100;
                let step = run.rec.poll(at(run.t));
                if let Some(job) = step.sync {
                    assert!(out.replace(job).is_none(), "one at a time");
                }
                let end = |c: &Command| matches!(c, Command::Finished { .. });
                done.extend(step.commands.into_iter().filter(end));
            }
            (done, out.take())
        };
        // All the sound is written, but the last job has not run for minutes.
        let (done, job) = look(&mut run, 3_000);
        assert!(done.is_empty());
        assert!(run.rec.status().saving);
        assert!(matches!(
            session::recover(run.dir.path()),
            Err(Error::InUse)
        ));
        // Lost on the way: there is another one, and still nothing is finished.
        drop(job.unwrap());
        let (done, job) = look(&mut run, 100);
        assert!(done.is_empty());
        job.unwrap().run().unwrap();
        let (done, job) = look(&mut run, 1);
        assert!(job.is_none());
        let end = Command::Finished {
            reason: FinishReason::Person,
            complete: true,
        };
        assert_eq!(done, [end]);
        let s = session::recover(run.dir.path()).unwrap();
        assert_eq!((s.state, s.duration_ms), (State::Finished, 10_000));
    }

    #[test]
    fn a_job_that_never_comes_back_is_told() {
        let mut run = Run::new();
        run.record(50);
        let mut out = None;
        let mut told = vec![];
        for tenth in 1..=1_000 {
            if tenth == 400 {
                run.rec.event(
                    Event::Finish {
                        reason: FinishReason::Person,
                    },
                    at(run.t),
                );
            }
            run.t += 100;
            run.rec.push(1, Pcm::F32(&[0.1; 4_800]), RATE, 1, at(run.t));
            let step = run.rec.poll(at(run.t));
            if let Some(job) = step.sync {
                assert!(out.replace((job, run.t)).is_none());
            }
            let warning = Command::Notify {
                notice: Notice::CannotWrite,
            };
            told.extend(step.commands.contains(&warning).then_some(run.t));
        }
        let (job, since) = out.unwrap();
        // While it records and again while it saves.
        assert_eq!(told, [since + 10_000, since + 70_000]);
        assert_eq!(run.rec.status().notices, [Notice::CannotWrite]);
        job.run().unwrap();
        run.wait(3);
        assert!(run.rec.status().notices.is_empty());
        assert_eq!(run.done, Some(PERSON));
    }

    #[test]
    fn only_the_end_of_the_system_makes_it_give_up() {
        let mut run = Run::new();
        run.record(50);
        run.room(Some(0));
        run.record(100);
        run.finish();
        run.wait(100);
        run.event(Event::SystemEnding);
        run.wait(29);
        assert_eq!(run.done, None);
        run.wait(1);
        assert_eq!(run.done, Some((FinishReason::Person, false)));
        // With a disk that works it is complete, and at once.
        let mut run = Run::new();
        run.record(50);
        run.event(Event::SystemEnding);
        run.poll();
        assert_eq!(run.done, Some((FinishReason::System, true)));
    }

    #[test]
    fn a_disk_that_refuses_for_long_ends_the_recording_but_keeps_the_sound() {
        let mut run = Run::new();
        run.record(50);
        run.room(Some(0));
        let mut minutes = 5;
        while run.rec.status().state != State::Finished {
            run.record(600);
            minutes += 1;
            assert!(minutes < 60);
        }
        assert!(minutes > 14, "{minutes}");
        assert_eq!(run.done, None);
        let heard = run.rec.status().duration_ms;
        run.room(None);
        run.wait(20);
        assert_eq!(run.done, Some((FinishReason::Disk, true)));
        let s = session::recover(run.dir.path()).unwrap();
        assert_eq!(s.duration_ms, heard);
    }
}
