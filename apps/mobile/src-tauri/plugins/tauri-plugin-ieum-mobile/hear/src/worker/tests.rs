use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

use super::*;
use crate::engine::{Parts, Voices};
use crate::heard::Stretch;
use crate::pieces::{Ear, Heard, Span};

/// Slow enough to be interrupted, and gives up as soon as it is asked to, like the engine.
struct Fake {
    stop: CancelToken,
    slow: bool,
    /// Voices cannot be told apart.
    deaf: bool,
    loads: Arc<AtomicUsize>,
}

fn work(stop: &CancelToken, slow: bool) -> Result<(), Trouble> {
    for _ in 0..if slow { 200 } else { 1 } {
        if stop.is_cancelled() {
            return Err(Trouble::Stopped);
        }
        thread::sleep(Duration::from_millis(1));
    }
    Ok(())
}

impl Engine for Fake {
    fn voices(&mut self) -> Result<Box<dyn Voices>, Trouble> {
        self.loads.fetch_add(1, Ordering::SeqCst);
        Ok(Box::new(Fake {
            stop: self.stop.clone(),
            slow: self.slow,
            deaf: self.deaf,
            ..Default::default()
        }))
    }

    fn words(&mut self, language: Option<&str>) -> Result<Box<dyn Ear>, Trouble> {
        self.loads.fetch_add(1, Ordering::SeqCst);
        match language {
            Some("el") => Err(Trouble::NoModel),
            Some("pl") => panic!("a fault of our own"),
            _ => Ok(Box::new(Fake {
                stop: self.stop.clone(),
                slow: self.slow,
                ..Default::default()
            })),
        }
    }
}

impl Voices for Fake {
    fn tell_apart(&mut self, parts: Parts) -> Result<Vec<Stretch>, Trouble> {
        if self.deaf {
            return Err(Trouble::Engine);
        }
        let mut samples = 0;
        while let Some(part) = parts()? {
            samples += part.len();
            work(&self.stop, self.slow)?;
        }
        let end_ms = (samples / 16) as u64;
        Ok(vec![
            Stretch {
                voice: 2,
                start_ms: 500,
                end_ms: end_ms + 99,
            },
            Stretch {
                voice: 1,
                start_ms: 0,
                end_ms: 400,
            },
        ])
    }
}

impl Default for Fake {
    fn default() -> Self {
        Self {
            stop: CancelToken::new(),
            slow: false,
            deaf: false,
            loads: Arc::default(),
        }
    }
}

impl Ear for Fake {
    fn transcribe(&mut self, pcm: &[f32]) -> Result<Heard, Trouble> {
        work(&self.stop, self.slow)?;
        Ok(Heard {
            text: format!("{} ms", pcm.len() / 16),
            ..Default::default()
        })
    }
    fn find_speech(&mut self, pcm: &[f32]) -> Result<Vec<Span>, Trouble> {
        Ok(vec![(0, pcm.len())])
    }
}

struct Bench {
    dir: tempfile::TempDir,
    worker: Worker,
    loads: Arc<AtomicUsize>,
}

const MINUTES: u64 = 120_000;

impl Bench {
    fn new(slow: bool) -> Self {
        Self::with(Fake {
            slow,
            ..Default::default()
        })
    }

    fn with(fake: Fake) -> Self {
        let dir = tempfile::tempdir().unwrap();
        for session in ["a", "b"] {
            let folder = dir.path().join("voice/sessions").join(session);
            fs::create_dir_all(&folder).unwrap();
            fs::write(folder.join("sound"), vec![0u8; MINUTES as usize * 32]).unwrap();
        }
        let loads = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&loads);
        let worker = Worker::new(dir.path().join("voice"), move |stop| {
            Box::new(Fake {
                stop,
                loads: counted,
                ..fake
            })
        });
        Self { dir, worker, loads }
    }

    fn add(&self, session: &str, language: &str) {
        self.ask(session, language, Value::Null);
    }

    fn ask(&self, session: &str, language: &str, alike: Value) {
        let job = json!({
            "session": session, "run": "r1", "durationMs": MINUTES, "language": language,
            "alike": alike,
            "sounds": [{ "file": format!("voice/sessions/{session}/sound"), "raw": true,
                         "startMs": 0, "durationMs": MINUTES }],
        });
        self.worker.add(serde_json::from_value(job).unwrap());
    }

    fn until(&self, found: impl Fn(&Value) -> bool) -> Value {
        let begun = Instant::now();
        while begun.elapsed() < Duration::from_secs(20) {
            let line = self.worker.next(Duration::from_secs(1));
            if !line.is_empty() {
                let line = serde_json::from_str(&line).unwrap();
                if found(&line) {
                    return line;
                }
            }
        }
        panic!("it never came: {}", self.worker.now());
    }

    fn ended(&self) -> (String, String) {
        let line = self.until(|l| l["type"] == "ended");
        let word = |key: &str| line[key].as_str().unwrap().to_owned();
        (word("session"), word("why"))
    }

    fn in_words(&self) {
        self.until(|l| l["current"]["step"] == "words" && l["current"]["atMs"] != 0);
    }

    fn file(&self, session: &str) -> Vec<Value> {
        records(
            &self
                .dir
                .path()
                .join("voice/sessions")
                .join(session)
                .join("heard.json"),
        )
    }
}

fn records(path: &Path) -> Vec<Value> {
    let text = fs::read_to_string(path).unwrap();
    text.lines()
        .filter(|l| !l.is_empty())
        .map(|l| serde_json::from_str(l).unwrap())
        .collect()
}

fn pieces(records: &[Value]) -> Vec<(u64, u64)> {
    let ms = |r: &Value, key: &str| r[key].as_u64().unwrap();
    let pieces = records.iter().filter(|r| r["kind"] == "piece");
    pieces.map(|r| (ms(r, "startMs"), ms(r, "endMs"))).collect()
}

/// What an uninterrupted run gives: the quietest place in silence is the first one looked at.
const WHOLE: [(u64, u64); 6] = [
    (0, 20_150),
    (20_150, 40_300),
    (40_300, 60_450),
    (60_450, 80_600),
    (80_600, 100_750),
    (100_750, 120_000),
];

fn yes(pair: &str) -> (String, String) {
    let (session, why) = pair.split_once(' ').unwrap();
    (session.into(), why.into())
}

#[test]
fn notes_are_written_down_one_after_another() {
    let b = Bench::new(false);
    b.add("a", "auto");
    b.add("b", "ko");
    b.add("b", "ko");
    assert_eq!(b.ended(), yes("a done"));
    assert_eq!(b.ended(), yes("b done"));
    let heard = b.file("a");
    assert_eq!(
        (heard[0]["kind"].as_str(), heard[0]["run"].as_str()),
        (Some("start"), Some("r1"))
    );
    let voices = json!([
        { "voice": 1, "startMs": 0, "endMs": 400 },
        { "voice": 2, "startMs": 500, "endMs": MINUTES },
    ]);
    assert_eq!(heard[1]["stretches"], voices);
    assert_eq!(pieces(&heard), WHOLE);
    assert_eq!(
        b.worker.now(),
        json!({ "current": null, "waiting": [], "resting": false, "working": false })
    );

    // Asking again for a note that is done does nothing more.
    let loads = b.loads.load(Ordering::SeqCst);
    b.add("a", "auto");
    assert_eq!(b.ended(), yes("a done"));
    assert_eq!(b.loads.load(Ordering::SeqCst), loads);
    assert_eq!(b.file("a"), heard);
}

#[test]
fn a_note_that_was_stopped_goes_on_where_it_was() {
    let b = Bench::new(true);
    b.add("a", "auto");
    b.add("b", "auto");
    b.in_words();
    b.worker.stop(Some("a"), "stopped");
    // Asked for again before it has even ended: it gets in line behind the other.
    b.add("a", "auto");
    assert_eq!(b.ended(), yes("a stopped"));
    let before = pieces(&b.file("a")).len();
    assert!(before > 0 && before < WHOLE.len());
    b.until(|l| l["current"]["session"] == "b");
    b.worker.stop(Some("b"), "hot");
    assert_eq!(b.ended(), yes("b hot"));
    assert_eq!(b.ended(), yes("a done"));
    let heard = b.file("a");
    assert_eq!(pieces(&heard), WHOLE);
    assert_eq!(heard.iter().filter(|r| r["kind"] == "voices").count(), 1);
}

#[test]
fn stopping_everything_also_ends_what_waits() {
    let b = Bench::new(true);
    b.add("a", "auto");
    b.until(|l| l["current"]["session"] == "a");
    b.add("b", "auto");
    b.worker.stop(None, "memory");
    let mut both = [b.ended(), b.ended()];
    both.sort();
    assert_eq!(both, [yes("a memory"), yes("b memory")]);
}

#[test]
fn it_rests_and_goes_on_with_nothing_lost_or_heard_twice() {
    let b = Bench::new(true);
    b.add("a", "auto");
    b.until(|l| l["current"]["atMs"] == 30_000);
    for (rest, loads) in [(Rest::Pause, 1), (Rest::LetGo, 1)] {
        b.worker.rest(rest);
        b.until(|l| l["resting"] == true);
        thread::sleep(Duration::from_millis(300));
        let at = b.worker.now();
        thread::sleep(Duration::from_millis(300));
        assert_eq!(b.worker.now(), at);
        assert_eq!(b.loads.load(Ordering::SeqCst), loads);
        b.worker.rest(Rest::No);
        b.until(|l| l["resting"] == false);
    }
    b.in_words();
    for rest in [Rest::Pause, Rest::LetGo] {
        b.worker.rest(rest);
        thread::sleep(Duration::from_millis(100));
        let heard = b.file("a");
        thread::sleep(Duration::from_millis(500));
        assert_eq!(b.file("a"), heard);
        b.worker.rest(Rest::No);
    }
    assert_eq!(b.ended(), yes("a done"));
    assert_eq!(pieces(&b.file("a")), WHOLE);
    // Voices twice, words twice.
    assert_eq!(b.loads.load(Ordering::SeqCst), 4);
}

/// Both look from outside: the recorder before it opens the microphone, and whoever wants to throw
/// away what was heard.
#[test]
fn it_says_whether_the_engine_has_let_go() {
    let b = Bench::new(true);
    let lock = b
        .dir
        .path()
        .join("voice/sessions/a")
        .join(crate::heard::HOLD);
    let is_held = || fs::File::open(&lock).unwrap().try_lock().is_err();
    let works = |yes: bool| {
        let begun = Instant::now();
        while b.worker.now()["working"] != yes {
            assert!(
                begun.elapsed() < Duration::from_secs(5),
                "working is not {yes}"
            );
            thread::sleep(Duration::from_millis(5));
        }
    };
    b.add("a", "auto");
    b.in_words();
    works(true);
    b.worker.rest(Rest::LetGo);
    works(false);
    // It goes on later, into the same file.
    assert!(is_held());
    b.worker.rest(Rest::No);
    works(true);
    b.worker.stop(Some("a"), "stopped");
    assert_eq!(b.ended(), yes("a stopped"));
    assert_eq!(b.worker.now()["working"], false);
    let begun = Instant::now();
    while is_held() {
        assert!(begun.elapsed() < Duration::from_secs(5));
        thread::sleep(Duration::from_millis(5));
    }
}

#[test]
fn a_note_that_waits_is_written_down_as_it_was_asked_for_last() {
    let b = Bench::new(true);
    b.add("a", "auto");
    b.until(|l| l["current"]["session"] == "a");
    b.add("b", "auto");
    b.add("b", "el");
    b.worker.stop(Some("a"), "stopped");
    assert_eq!(b.ended(), yes("a stopped"));
    assert_eq!(b.ended(), yes("b no-model"));
}

#[test]
fn what_is_resting_can_be_stopped() {
    let b = Bench::new(true);
    for rest in [Rest::Pause, Rest::LetGo] {
        b.worker.rest(Rest::No);
        b.add("a", "auto");
        b.until(|l| l["current"]["session"] == "a");
        b.worker.rest(rest);
        b.worker.stop(None, "time");
        assert_eq!(b.ended(), yes("a time"));
    }
}

#[test]
fn trouble_ends_one_note_with_its_word() {
    let b = Bench::new(false);
    b.add("a", "el");
    assert_eq!(b.ended(), yes("a no-model"));
    b.add("a", "pl");
    assert_eq!(b.ended(), yes("a engine"));
    fs::remove_file(b.dir.path().join("voice/sessions/a/sound")).unwrap();
    b.add("a", "auto");
    assert_eq!(b.ended(), yes("a sound"));
    b.add("gone", "auto");
    assert_eq!(b.ended(), yes("gone disk"));
    b.add("b", "auto");
    assert_eq!(b.ended(), yes("b done"));
}

/// A note whose text is saved, with two voices that never speak at the same time.
fn saved(b: &Bench) {
    let speaks = |voice: u64| {
        let at = move |window: u64| (window + voice * 10) * 30_000;
        (0..10).map(move |w| json!({ "voice": voice, "startMs": at(w), "endMs": at(w) + 5000 }))
    };
    let stretches: Vec<Value> = (0..2).flat_map(speaks).collect();
    let note = json!({ "kind": "transcribe", "voices": { "run": "r0", "stretches": stretches } });
    let folder = b.dir.path().join("voice/sessions/a");
    fs::write(folder.join("note.json"), note.to_string()).unwrap();
}

#[test]
fn whether_two_voices_are_one_person_is_found_out_quietly() {
    let b = Bench::new(false);
    saved(&b);
    b.ask("a", "auto", "only".into());
    let now = b.until(|l| l["current"]["session"] == "a");
    assert_eq!(
        (&now["current"]["step"], &now["current"]["quiet"]),
        (&json!("alike"), &json!(true))
    );
    let ended = b.until(|l| l["type"] == "ended");
    assert_eq!(
        (&ended["why"], &ended["quiet"]),
        (&json!("done"), &json!(true))
    );
    // Nothing else is written, and no words were looked for.
    assert_eq!(
        b.file("a"),
        [json!({ "kind": "alike", "groups": [[0, 1]] })]
    );
    assert_eq!(b.loads.load(Ordering::SeqCst), 1);
}

#[test]
fn it_is_found_out_before_the_words_when_it_is_asked_for_first() {
    let b = Bench::new(false);
    b.ask("a", "auto", "first".into());
    assert_eq!(b.ended(), yes("a done"));
    let kinds: Vec<Value> = b.file("a").iter().map(|r| r["kind"].clone()).collect();
    assert_eq!(kinds[..4], ["start", "voices", "alike", "piece"]);
    assert_eq!(pieces(&b.file("a")), WHOLE);
    // Asked for once more, there is nothing left to do.
    let heard = b.file("a");
    b.ask("a", "auto", "only".into());
    assert_eq!(b.ended(), yes("a done"));
    assert_eq!(b.file("a"), heard);
}

#[test]
fn a_note_is_done_although_its_voices_cannot_be_compared() {
    let b = Bench::with(Fake {
        deaf: true,
        ..Default::default()
    });
    saved(&b);
    b.ask("a", "auto", "only".into());
    assert_eq!(b.ended(), yes("a done"));
    // Nobody knows its voices.
    b.ask("b", "auto", "only".into());
    assert_eq!(b.ended(), yes("b done"));
    assert!(b.file("a").is_empty() && b.file("b").is_empty());
}

#[test]
fn comparing_makes_way_at_once_and_is_done_again() {
    let b = Bench::new(true);
    saved(&b);
    b.ask("a", "auto", "only".into());
    b.until(|l| l["current"]["step"] == "alike");
    for rest in [Rest::Pause, Rest::LetGo] {
        thread::sleep(Duration::from_millis(50));
        b.worker.rest(rest);
        thread::sleep(Duration::from_millis(300));
        assert!(b.file("a").is_empty());
        b.worker.rest(Rest::No);
    }
    assert_eq!(b.ended(), yes("a done"));
    assert_eq!(
        b.file("a"),
        [json!({ "kind": "alike", "groups": [[0, 1]] })]
    );

    // Stopped, it leaves nothing behind.
    fs::remove_file(b.dir.path().join("voice/sessions/a/heard.json")).unwrap();
    b.ask("a", "auto", "only".into());
    b.until(|l| l["current"]["step"] == "alike" && l["working"] == true);
    b.worker.stop(Some("a"), "hot");
    assert_eq!(b.ended(), yes("a hot"));
    assert!(b.file("a").is_empty());
}
