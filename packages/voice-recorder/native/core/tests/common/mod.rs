#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};

use ieum_voice_core::clock::Now;
use ieum_voice_core::formats::Sound;
use ieum_voice_core::machine::{Command, Event, Limits, Notice, Platform};
use ieum_voice_core::opus_file::OpusFile;
use ieum_voice_core::recorder::{Options, Pcm, Recorder};
use ieum_voice_core::session::{FinishReason, Reason, Session};

/// On a phone the tests run somewhere else, and are told where these are.
pub fn fixtures() -> PathBuf {
    let here = || PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    std::env::var_os("IEUM_FIXTURES").map_or_else(here, PathBuf::from)
}

pub const WALL: i64 = 1_800_000_000_000;

pub fn now(t: i64) -> Now {
    Now {
        boot_ms: 9_000_000 + t,
        wall_ms: WALL + t,
    }
}

pub fn options() -> Options {
    Options {
        platform: Platform::Computer,
        microphone: None,
        complexity: 0,
        limits: Limits::default(),
    }
}

/// A voice-like tone whose value depends only on the position, never repeating.
/// Nothing below 400 Hz: the codec's speech mode shifts the phase there.
pub fn voice(i: u64) -> f32 {
    let t = i as f64 / 48_000.0;
    let phase =
        std::f64::consts::TAU * (140.0 * t) - 60.0 * (t * 2.1).cos() - 90.0 * (t * 0.37).cos();
    let loud = 0.55 + 0.45 * (t * 7.3).sin();
    let tone: f64 = (3..14).map(|k| (phase * f64::from(k)).sin()).sum();
    (tone * loud * 0.06) as f32
}

pub struct Rig {
    pub rec: Recorder,
    pub t: i64,
    pub dir: PathBuf,
    /// Samples handed over so far, also those that were refused.
    pub given: u64,
    pub commands: Vec<Command>,
    /// Length of the newest sound file when it was last synced.
    pub synced: Vec<(PathBuf, u64)>,
    pub jobs: usize,
    pub done: Option<FinishReason>,
    /// Jobs may fail.
    pub tolerant: bool,
    /// The last `Open`.
    pub number: u64,
    /// When there was sound last, and when `session.json` was written.
    pub heard_at: i64,
    pub said_at: i64,
}

impl Rig {
    pub fn start(dir: &Path) -> Self {
        Self::with(Recorder::start(dir, &options(), now(0)).unwrap(), dir, 0)
    }

    pub fn with(rec: Recorder, dir: &Path, t: i64) -> Self {
        let mut r = Self {
            rec,
            t,
            dir: dir.to_owned(),
            given: 0,
            commands: vec![],
            synced: vec![],
            jobs: 0,
            done: None,
            tolerant: false,
            number: 0,
            heard_at: t,
            said_at: t,
        };
        r.poll();
        r
    }

    pub fn poll(&mut self) {
        let step = self.rec.poll(now(self.t));
        for c in &step.commands {
            if let Command::Open { number, .. } = c {
                self.number = *number;
            }
            if let Command::Finished { reason, complete } = c {
                assert!(complete);
                assert_eq!(self.done.replace(*reason), None);
            }
        }
        self.commands.extend(step.commands);
        if let Some(job) = step.sync {
            let done = job.run();
            assert!(done.is_ok() || self.tolerant, "{done:?}");
            self.jobs += 1;
            self.said_at = self.t;
            self.synced = sound_files(&self.dir)
                .into_iter()
                .map(|p| (p.clone(), fs::metadata(&p).unwrap().len()))
                .collect();
        }
    }

    /// Sound of 48 kHz in pieces of 10 ms, a poll every 100 ms.
    pub fn record(&mut self, ms: i64) {
        for i in 1..=ms / 10 {
            self.t += 10;
            let x: Vec<f32> = (self.given..self.given + 480).map(voice).collect();
            self.given += 480;
            self.heard_at = self.t;
            self.rec
                .push(self.number, Pcm::F32(&x), 48_000, 1, now(self.t));
            if i % 10 == 0 {
                self.poll();
            }
        }
    }

    pub fn silent(&mut self, ms: i64) {
        for _ in 0..ms / 100 {
            self.t += 100;
            self.poll();
        }
    }

    pub fn event(&mut self, e: Event) {
        self.rec.event(e, now(self.t));
        self.poll();
    }

    /// Runs the loop to its end.
    pub fn finish(&mut self) -> Session {
        self.event(Event::Finish {
            reason: FinishReason::Person,
        });
        self.end()
    }

    pub fn end(&mut self) -> Session {
        for _ in 0..5 {
            if self.done.is_some() {
                break;
            }
            self.silent(100);
        }
        assert!(self.done.is_some(), "it never ended");
        session(&self.dir)
    }

    pub fn notices(&self) -> Vec<Notice> {
        let notice = |c: &Command| match c {
            Command::Notify { notice } => Some(notice.clone()),
            _ => None,
        };
        self.commands.iter().filter_map(notice).collect()
    }

    /// The recorder is gone, and its files are as old as this clock says.
    pub fn dies(self) {
        let (dir, heard_at, said_at) = (self.dir.clone(), self.heard_at, self.said_at);
        drop(self);
        let age = |path: PathBuf, t: i64| {
            let ms = std::time::Duration::from_millis(now(t).wall_ms as u64);
            let file = fs::File::options().write(true).open(path).unwrap();
            file.set_modified(std::time::UNIX_EPOCH + ms).unwrap();
        };
        age(sound_files(&dir).pop().unwrap(), heard_at);
        age(dir.join("session.json"), said_at);
    }

    pub fn call(&mut self, ms: i64) {
        self.event(Event::Interrupted {
            reason: Reason::Call,
        });
        self.silent(ms);
        self.event(Event::InterruptionEnded);
    }
}

pub fn session(dir: &Path) -> Session {
    serde_json::from_slice(&fs::read(dir.join("session.json")).unwrap()).unwrap()
}

pub fn sound_files(dir: &Path) -> Vec<PathBuf> {
    let mut list: Vec<PathBuf> = fs::read_dir(dir.join("audio"))
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|e| e == "opus"))
        .collect();
    list.sort();
    list
}

/// All the sound of a session in order, at 48 kHz.
pub fn sound(dir: &Path, session: &Session) -> Vec<f32> {
    let mut out = Vec::new();
    for piece in &session.audio {
        let file = fs::File::open(dir.join(&piece.file)).unwrap();
        let mut f = OpusFile::open(file, 48_000).unwrap();
        while f.read(&mut out).unwrap() {}
    }
    out
}

/// The sound is the input from sample `from` on: no other shift fits better.
/// The codec itself gives speech out some three samples early.
pub fn assert_is_input(got: &[f32], from: u64) {
    const REACH: usize = 480;
    let want: Vec<f32> = (from..from + got.len() as u64).map(voice).collect();
    // At the start, in the middle and at the end.
    let part = (got.len() - 2 * REACH).min(24_000);
    for start in [REACH, (got.len() - part) / 2, got.len() - part - REACH] {
        let fit = |lag: usize| -> f64 {
            let x = &got[start..start + part];
            let y = &want[start + lag - REACH..];
            let (mut both, mut own) = (0f64, 1e-9f64);
            for (a, b) in x.iter().zip(y) {
                both += f64::from(a * b);
                own += f64::from(b * b);
            }
            both / own.sqrt()
        };
        let best = (0..2 * REACH)
            .max_by(|a, b| fit(*a).total_cmp(&fit(*b)))
            .unwrap();
        assert!(
            best.abs_diff(REACH) <= 4,
            "{} samples off at {start}",
            best as i64 - REACH as i64
        );
    }
}

/// Everything is as old in the copy.
pub fn copy_dir(from: &Path, to: &Path) {
    fs::create_dir_all(to.join("audio")).unwrap();
    let mut files = sound_files(from);
    files.push(from.join("session.json"));
    for path in files.iter().filter(|p| p.exists()) {
        let copy = to.join(path.strip_prefix(from).unwrap());
        fs::copy(path, &copy).unwrap();
        let changed = fs::metadata(path).unwrap().modified().unwrap();
        let file = fs::File::options().write(true).open(copy).unwrap();
        file.set_modified(changed).unwrap();
    }
}
