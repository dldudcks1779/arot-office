use std::fs::{self, File};
use std::sync::atomic::{AtomicI64, Ordering};

use ieum_voice_core::formats::Sound as _;
use ieum_voice_core::opus_file::OpusFile;
use ieum_voice_core::session::{self, Session};
use serde_json::{Value, json};

use super::*;

const PIECE: usize = 1_920; // 40 ms

/// A phone in a test: time stands still unless the test moves it.
struct Phone {
    driver: Driver,
    dir: PathBuf,
    boot: Arc<AtomicI64>,
    open: Vec<u64>,
    lines: Vec<Value>,
    given: u64,
}

fn clock(boot: &Arc<AtomicI64>) -> Clock {
    let boot = Arc::clone(boot);
    Box::new(move || {
        let boot_ms = boot.load(Ordering::SeqCst);
        Now {
            boot_ms,
            wall_ms: 1_800_000_000_000 + boot_ms,
        }
    })
}

/// A tone that never repeats, so that a hole or a swap shows.
fn voice(i: u64) -> i16 {
    let t = i as f64 / 48_000.0;
    let sweep = std::f64::consts::TAU * (400.0 * t + 35.0 * t * t);
    (sweep.sin() * 9_000.0 + (sweep * 1.5).sin() * 5_000.0) as i16
}

fn resumed() -> Settings {
    Settings {
        resume: Some(Reason::Recorder),
        ..Settings::default()
    }
}

impl Phone {
    fn start(dir: &Path, settings: &Settings) -> Self {
        Self::at(dir, settings, 5_000_000)
    }

    fn at(dir: &Path, settings: &Settings, boot_ms: i64) -> Self {
        let boot = Arc::new(AtomicI64::new(boot_ms));
        let driver = Driver::start(dir, settings, clock(&boot)).unwrap();
        let mut phone = Self {
            driver,
            dir: dir.to_owned(),
            boot,
            open: vec![],
            lines: vec![],
            given: 0,
        };
        phone.until("open");
        phone
    }

    fn now(&self) -> i64 {
        self.boot.load(Ordering::SeqCst)
    }

    fn wait(&self, ms: i64) -> i64 {
        self.boot.fetch_add(ms, Ordering::SeqCst) + ms
    }

    fn line(&mut self, line: &str) -> Value {
        let v: Value = serde_json::from_str(line).unwrap();
        match v["type"].as_str().unwrap() {
            "open" => {
                if !v["keepCurrent"].as_bool().unwrap() {
                    self.open.clear();
                }
                self.open.push(v["number"].as_u64().unwrap());
            }
            "close" => match v["number"].as_u64() {
                Some(n) => self.open.retain(|o| *o != n),
                None => self.open.clear(),
            },
            _ => {}
        }
        self.lines.push(v.clone());
        v
    }

    /// Reads lines until one of this type comes.
    fn until(&mut self, kind: &str) -> Value {
        loop {
            match self.driver.next(Duration::from_secs(10)) {
                Next::Line(line) => {
                    let v = self.line(&line);
                    if v["type"] == kind {
                        return v;
                    }
                }
                other => panic!("no {kind}, but {other:?} after {:?}", self.lines),
            }
        }
    }

    fn piece(&mut self) -> Vec<i16> {
        let from = self.given;
        self.given += PIECE as u64;
        (from..self.given).map(voice).collect()
    }

    /// Sound from the newest microphone. The loop gets to run every second.
    fn record(&mut self, ms: u64) {
        for i in 1..=ms / 40 {
            let pcm = self.piece();
            let at = self.wait(40);
            let number = *self.open.last().unwrap();
            self.driver.sound(number, pcm, 48_000, 1, at);
            if i % 25 == 0 {
                self.settle();
            }
        }
        self.settle();
    }

    /// Until the loop has taken everything and said what it had to say.
    fn settle(&mut self) {
        // The first may have begun before the last piece was handed over.
        for _ in 0..2 {
            let before = self.driver.shared.turns.load(Ordering::SeqCst);
            while self.driver.shared.turns.load(Ordering::SeqCst) == before {
                thread::sleep(Duration::from_millis(1));
            }
        }
        while let Next::Line(line) = self.driver.next(Duration::ZERO) {
            self.line(&line);
        }
    }

    fn event(&mut self, event: Value) {
        self.driver.event(serde_json::from_value(event).unwrap());
        self.settle();
    }

    fn finish(mut self) -> (Session, Vec<Value>) {
        self.driver.event(Event::Finish {
            reason: FinishReason::Person,
        });
        let last = self.until("finished");
        assert_eq!(
            last,
            json!({"type":"finished","reason":"person","complete":true})
        );
        assert_eq!(self.driver.next(Duration::from_secs(5)), Next::Ended);
        (session::read(&self.dir).unwrap().unwrap(), self.lines)
    }
}

/// How well the sound of the session is the input, at its worst 100 ms.
fn worst_fit(dir: &Path, session: &Session) -> f64 {
    let mut sound = Vec::new();
    for p in &session.audio {
        let file = File::open(dir.join(&p.file)).unwrap();
        let mut f = OpusFile::open(file, 48_000).unwrap();
        while f.read(&mut sound).unwrap() {}
    }
    let mut worst = 1.0f64;
    for start in (4_800..sound.len().saturating_sub(9_600)).step_by(4_800) {
        // The codec gives speech out a few samples early.
        let fit = |lag: i64| {
            let (mut both, mut a, mut b) = (0.0, 1e-9, 1e-9);
            for (i, x) in sound.iter().enumerate().skip(start).take(4_800) {
                let (x, y) = (f64::from(*x), f64::from(voice((i as i64 + lag) as u64)));
                both += x * y;
                a += x * x;
                b += y * y;
            }
            both / f64::sqrt(a * b)
        };
        worst = worst.min((-8..=8).map(fit).fold(0.0, f64::max));
    }
    worst
}

#[test]
fn records_every_sample_and_ends_whole() {
    let dir = tempfile::tempdir().unwrap();
    let mut phone = Phone::start(dir.path(), &Settings::default());
    phone.record(12_000);
    let status: Value = serde_json::from_str(&phone.driver.status().unwrap()).unwrap();
    assert_eq!(status["state"], "recording");
    assert_eq!(status["durationMs"], 12_000);
    assert!(status["level"].as_f64().unwrap() > 0.2);
    let again: Value = serde_json::from_str(&phone.driver.status().unwrap()).unwrap();
    assert!(
        again["level"].as_f64().unwrap() < 0.01,
        "the level is taken"
    );

    let (session, lines) = phone.finish();
    assert_eq!(session.duration_ms, 12_000);
    assert!(session.gaps.is_empty());
    assert!(worst_fit(dir.path(), &session) > 0.9);
    let statuses = lines.iter().filter(|l| l["type"] == "status").count();
    assert!(statuses <= 4, "{statuses} lines for a quiet recording");
}

#[test]
fn a_call_becomes_a_break_the_screen_hears_of() {
    let dir = tempfile::tempdir().unwrap();
    let mut phone = Phone::start(dir.path(), &Settings::default());
    phone.record(3_000);
    phone.event(json!({"type":"interrupted","reason":"call"}));
    let held = phone.lines.last().unwrap().clone();
    assert_eq!(held["status"]["state"], "waiting-microphone");
    assert_eq!(held["status"]["openGap"]["reason"], "call");
    phone.wait(5_000);
    phone.event(json!({"type":"interruption-ended"}));
    phone.record(3_000);
    let (session, _) = phone.finish();
    assert_eq!(session.duration_ms, 6_000);
    assert_eq!(session.gaps.len(), 1);
    let gap = &session.gaps[0];
    assert_eq!((gap.at_ms, gap.length_ms), (3_000, 5_000));
}

#[test]
fn a_panic_costs_a_moment_and_not_the_recording() {
    let dir = tempfile::tempdir().unwrap();
    let mut phone = Phone::start(dir.path(), &Settings::default());
    phone.record(5_000);
    let old = phone.open[0];
    phone.driver.fall();
    phone.until("close");
    // A disk job may still have held the folder.
    phone.wait(REOPEN_EVERY_MS);
    phone.until("open");
    let new = *phone.open.last().unwrap();
    assert!(new >= NUMBERS && new != old);

    // The old microphone has not heard of it yet.
    let at = phone.now();
    let late = vec![9_000; PIECE];
    phone.driver.sound(old, late, 48_000, 1, at);
    phone.event(json!({"type":"lost","number":old}));
    assert_eq!(phone.open, [new]);

    phone.record(5_000);
    let (session, _) = phone.finish();
    assert_eq!(session.audio.len(), 2, "it went on in a new file");
    // At most the page that was not full yet is lost.
    assert!(
        (9_500..=10_000).contains(&session.duration_ms),
        "{}",
        session.duration_ms
    );
    assert_eq!(session.gaps.len(), 1);
    assert_eq!(session.gaps[0].reason, Reason::Recorder);
}

#[test]
fn gives_up_after_many_falls_and_keeps_the_sound() {
    let dir = tempfile::tempdir().unwrap();
    let mut phone = Phone::start(dir.path(), &Settings::default());
    phone.record(2_000);
    for _ in 0..=MOST_FALLS {
        phone.wait(1_000);
        phone.driver.fall();
        phone.until("close");
    }
    let last = phone.until("finished");
    assert_eq!(last["complete"], false);
    drop(phone);
    let mut tries = 0;
    let session = loop {
        // The last disk job lets the folder go in its own time.
        match session::recover(dir.path()) {
            Err(Error::InUse) if tries < 100 => thread::sleep(Duration::from_millis(10)),
            other => break other.unwrap(),
        }
        tries += 1;
    };
    assert!((1_500..=2_000).contains(&session.duration_ms));
}

#[test]
fn goes_on_after_the_process_died() {
    let dir = tempfile::tempdir().unwrap();
    let mut phone = Phone::start(dir.path(), &Settings::default());
    phone.record(6_000);
    // As far as a copy of the folder can tell, the process is gone.
    let copy = tempfile::tempdir().unwrap();
    fs::create_dir(copy.path().join("audio")).unwrap();
    for f in ["session.json", "audio/0001.opus"] {
        fs::copy(dir.path().join(f), copy.path().join(f)).unwrap();
    }
    let mut phone = Phone::at(copy.path(), &resumed(), phone.now() + 20_000);
    phone.record(2_000);
    let (session, _) = phone.finish();
    assert_eq!(session.audio.len(), 2);
    assert!(
        (7_500..=8_000).contains(&session.duration_ms),
        "{}",
        session.duration_ms
    );
    assert_eq!(session.gaps[0].reason, Reason::Recorder);
    assert!(session.gaps[0].length_ms.abs_diff(20_000) < 600);
    let again = Driver::start(copy.path(), &resumed(), Box::new(crate::clock::system));
    assert!(matches!(again, Err(Error::Closed)));
}

#[test]
fn a_second_recorder_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let _phone = Phone::start(dir.path(), &Settings::default());
    let clock = Box::new(crate::clock::system);
    let again = Driver::start(dir.path(), &Settings::default(), clock);
    assert!(matches!(again, Err(Error::InUse)));
}

#[test]
fn the_older_microphone_goes_first() {
    let dir = tempfile::tempdir().unwrap();
    let settings = Settings {
        microphone: Some("headset".into()),
        resume: None,
    };
    let mut phone = Phone::start(dir.path(), &settings);
    let own = json!({"id":"phone","name":"Phone"});
    let headset = json!({"id":"headset","name":"Headset"});
    let first = phone.open[0];
    phone.event(json!({"type":"open-failed","number":first,"why":"failed"}));
    phone.event(json!({"type":"devices","devices":[own]}));
    phone.record(2_000);
    phone.event(json!({"type":"devices","devices":[own, headset]}));
    // Ten seconds later the headset is tried beside the phone's own.
    phone.record(9_960);
    phone.wait(40);
    phone.settle();
    assert_eq!(phone.open.len(), 2, "{:?}", phone.lines);
    let (old, new) = (phone.open[0], phone.open[1]);
    // Both heard the same second, and the newer one's pieces came in first.
    let (from, start) = (phone.given, phone.now() - 40);
    phone.wait(960);
    for number in [new, old] {
        phone.given = from;
        for i in 1..=25 {
            let pcm = phone.piece();
            phone.driver.sound(number, pcm, 48_000, 1, start + 40 * i);
        }
    }
    phone.settle();
    assert_eq!(phone.open, [new]);
    phone.record(2_000);
    let (session, _) = phone.finish();
    let given_ms = 2_000 + 9_960 + 1_000 + 2_000;
    assert!(
        session.duration_ms.abs_diff(given_ms) <= 2,
        "{} of {given_ms}",
        session.duration_ms
    );
    assert!(session.gaps.is_empty(), "{:?}", session.gaps);
}

#[test]
fn the_system_ends_it_and_the_session_is_whole() {
    let dir = tempfile::tempdir().unwrap();
    let mut phone = Phone::start(dir.path(), &Settings::default());
    phone.record(2_000);
    phone.driver.event(Event::SystemEnding);
    let last = phone.until("finished");
    assert_eq!(
        last,
        json!({"type":"finished","reason":"system","complete":true})
    );
}

#[test]
fn sound_that_waited_behind_a_slow_disk_is_not_taken_for_sleep() {
    let dir = tempfile::tempdir().unwrap();
    let mut phone = Phone::start(dir.path(), &Settings::default());
    phone.record(1_000);
    let number = phone.open[0];
    {
        // The loop stops at the end of its turn, as it would on a disk that does
        // not answer, and twenty seconds come in meanwhile.
        let shared = Arc::clone(&phone.driver.shared);
        let _held = lock(&shared.latest);
        thread::sleep(TICK * 2);
        for _ in 0..500 {
            let pcm = phone.piece();
            let at = phone.wait(40);
            phone.driver.sound(number, pcm, 48_000, 1, at);
        }
    }
    phone.settle();
    phone.record(1_000);
    let (session, _) = phone.finish();
    assert_eq!(session.duration_ms, 22_000);
    assert!(session.gaps.is_empty(), "{:?}", session.gaps);
    assert!(worst_fit(dir.path(), &session) > 0.9);
}
