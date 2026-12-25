//! Shows that in a program linked like the iPhone app, which itself aborts on a
//! panic, each library still catches its own: the recorder, what writes notes down
//! and the spreadsheet engine. Also that the speech engine still catches its C++
//! exceptions and the app those of Objective-C, because the linker keeps all of it
//! in one table with room for three languages (`../apple_prelink.rs`). A recording
//! runs through everything. A wrong table ends the program.

use std::ffi::{CStr, CString, c_char, c_void};
use std::fs::{self, File};
use std::path::Path;
use std::time::{Duration, Instant};

unsafe extern "C" {
    fn ieum_sheets_engine_new(folder: *const u8, length: usize) -> *mut c_void;
    fn ieum_sheets_engine_handle_line(
        engine: *const c_void,
        line: *const u8,
        length: usize,
        answered: *mut usize,
    ) -> *mut u8;

    fn ieum_voice_start(dir: *const c_char, settings: *const c_char, why: *mut *mut c_char) -> i64;
    fn ieum_voice_sound(
        id: i64,
        number: u64,
        pcm: *const i16,
        count: usize,
        rate: u32,
        channels: u16,
        boot_ms: i64,
    );
    fn ieum_voice_event(id: i64, json: *const c_char) -> bool;
    fn ieum_voice_next(id: i64, wait_ms: u64) -> *mut c_char;
    fn ieum_voice_boot_ms() -> i64;

    fn ieum_hear_can() -> bool;
    fn ieum_hear_open(voice: *const c_char);
    fn ieum_hear_add(job: *const c_char) -> *mut c_char;
    fn ieum_hear_next(wait_ms: u64) -> *mut c_char;
}

fn c(text: &str) -> CString {
    CString::new(text).expect("no zero in it")
}

/// The strings are few and are not given back.
fn text(s: *mut c_char) -> Option<String> {
    // SAFETY: the libraries give out C strings or null.
    (!s.is_null()).then(|| unsafe { CStr::from_ptr(s) }.to_string_lossy().into_owned())
}

/// The spreadsheet engine's answer to one request.
fn sheets(engine: *const c_void, command: &str) -> String {
    let line = format!(r#"{{"version":1,"requestId":"a","command":"{command}"}}"#);
    let mut length = 0;
    // SAFETY: the engine lives until the end, and the answer is as long as it says.
    unsafe {
        let answer =
            ieum_sheets_engine_handle_line(engine, line.as_ptr(), line.len(), &raw mut length);
        assert!(!answer.is_null());
        String::from_utf8_lossy(std::slice::from_raw_parts(answer, length)).into_owned()
    }
}

struct Recording {
    id: i64,
    /// The microphone the recorder asked for last.
    open: u64,
    opened: usize,
    closed: usize,
    last: String,
}

impl Recording {
    fn begin(dir: &Path) -> Self {
        fs::create_dir_all(dir).expect("make the note's folder");
        let (dir, settings) = (c(&dir.to_string_lossy()), c(r#"{"microphone":"phone"}"#));
        let mut why = std::ptr::null_mut();
        // SAFETY: all three live through the call.
        let id = unsafe { ieum_voice_start(dir.as_ptr(), settings.as_ptr(), &raw mut why) };
        assert!(id > 0, "the recorder does not start: {:?}", text(why));
        Self {
            id,
            open: 0,
            opened: 0,
            closed: 0,
            last: String::new(),
        }
    }

    /// Whether the recorder said something, or `None` when the recording is over.
    fn listen(&mut self, wait_ms: u64) -> Option<bool> {
        // SAFETY: a number is all it takes.
        let line = text(unsafe { ieum_voice_next(self.id, wait_ms) })?;
        if line.contains(r#""type":"open""#) {
            let number = line.split(r#""number":"#).nth(1).expect("a number");
            let digits: String = number.chars().take_while(char::is_ascii_digit).collect();
            self.open = digits.parse().expect("a number");
            self.opened += 1;
        }
        self.closed += usize::from(line.contains(r#""type":"close""#));
        let said = !line.is_empty();
        if said {
            self.last = line;
        }
        Some(said)
    }

    fn until(&mut self, what: &str, done: impl Fn(&Self) -> bool) {
        let end = Instant::now() + Duration::from_secs(20);
        while !done(self) {
            assert!(Instant::now() < end, "{what}; last: {}", self.last);
            assert!(self.listen(100).is_some(), "{what}: it is over");
        }
    }

    fn hear(&mut self, tenths: usize) {
        let pcm = [900i16; 4_800];
        for _ in 0..tenths {
            std::thread::sleep(Duration::from_millis(100));
            // SAFETY: the samples are copied during the call.
            unsafe {
                let now = ieum_voice_boot_ms();
                ieum_voice_sound(self.id, self.open, pcm.as_ptr(), pcm.len(), 48_000, 1, now);
            }
            while self.listen(0) == Some(true) {}
        }
    }

    fn tell(&self, event: &str) {
        // SAFETY: the string lives through the call.
        assert!(
            unsafe { ieum_voice_event(self.id, c(event).as_ptr()) },
            "{event}"
        );
    }
}

/// Asks for a note to be written down and returns why that ended.
fn write_down(run: &str) -> String {
    let sound = r#"{"file":"voice/sessions/note/audio/0001.opus","startMs":0,"durationMs":1000}"#;
    let job = format!(
        r#"{{"session":"note","run":"{run}","sounds":[{sound}],"durationMs":1000,"language":"en"}}"#
    );
    // SAFETY: the string lives through the call.
    let refused = text(unsafe { ieum_hear_add(c(&job).as_ptr()) });
    assert_eq!(refused, None, "the note is not taken");
    let end = Instant::now() + Duration::from_secs(60);
    while Instant::now() < end {
        // SAFETY: nothing goes in.
        let line = text(unsafe { ieum_hear_next(500) }).expect("a line");
        if line.contains(r#""type":"ended""#) {
            let why = line.split(r#""why":""#).nth(1).expect("a reason");
            return why.split('"').next().expect("a reason").to_owned();
        }
    }
    panic!("the note never ended");
}

/// `model` is the small speech detector. The line of notes looks only at the size of
/// a model that is in its place, so with zeros behind it, it stands in for the two
/// large ones: enough for the engine to begin to load it.
fn models(voice: &Path, model: &Path) {
    let folder = voice.join("models");
    fs::create_dir_all(&folder).expect("make the models' folder");
    // `hear/src/models.rs`
    for (name, bytes) in [
        ("silero-vad-v6.2-F32.gguf", 1_241_056),
        ("Nemotron-3-Diarization-Q8_0.gguf", 108_664_384),
        ("cohere-transcribe-2.0-nano-Q5_K_M.gguf", 385_788_960),
    ] {
        let path = folder.join(name);
        fs::copy(model, &path).expect("copy the model");
        let file = File::options().write(true).open(&path).expect("open it");
        file.set_len(bytes).expect("make it longer");
    }
}

/// # Safety
/// `folder` (empty, the program's own) and `model` are C strings, and nothing else
/// runs in the program. Called once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ios_unwind_check(folder: *const c_char, model: *const c_char) {
    // SAFETY: the caller's promise.
    let [folder, model] = [folder, model].map(|s| unsafe { CStr::from_ptr(s) }.to_string_lossy());
    let voice = Path::new(folder.as_ref()).join("voice");
    let note = voice.join("sessions/note");
    // SAFETY: an empty folder rule.
    let engine = unsafe { ieum_sheets_engine_new(std::ptr::null(), 0) };
    assert!(!engine.is_null());

    let mut recording = Recording::begin(&note);
    recording.until("no microphone is asked for", |r| r.opened == 1);
    recording.hear(10);

    for _ in 0..3 {
        let answer = sheets(engine, "__ieum_test_panic");
        assert!(
            answer.contains("could not process this request"),
            "{answer}"
        );
    }
    let answer = sheets(engine, "dance");
    assert!(answer.contains(r#""ok":false"#), "{answer}");
    println!("caught: a panic in the spreadsheet engine");

    // SAFETY: nothing goes in.
    assert!(unsafe { ieum_hear_can() });
    models(&voice, Path::new(model.as_ref()));
    let place = c(&voice.to_string_lossy());
    // SAFETY: the string lives through the call.
    unsafe { ieum_hear_open(place.as_ptr()) };
    for _ in 0..3 {
        assert_eq!(write_down("test-panic"), "engine");
    }
    println!("caught: a panic in what writes notes down");

    // The engine's own test hook: it throws, and catches, each time it lets go of a model.
    // What it says of that goes to stderr, where check.sh looks for it. The stand-in is
    // no model that tells voices apart, so the note ends there.
    // SAFETY: the caller's promise; the libraries' threads read no other variable.
    unsafe { std::env::set_var("TRANSCRIBE_TEST_TEARDOWN_THROW", "1") };
    assert_eq!(write_down("a"), "engine");
    println!("caught: a C++ exception in the speech engine");

    recording.hear(10);
    assert_eq!(
        (recording.opened, recording.closed),
        (1, 0),
        "the recording was cut"
    );
    recording.tell(r#"{"type":"test-panic"}"#);
    recording.until("the panic was not noticed", |r| r.closed == 1);
    recording.until("no new file was begun", |r| r.opened == 2);
    recording.hear(10);
    recording.tell(r#"{"type":"finish","reason":"person"}"#);
    while recording.listen(5_000).is_some() {}
    let last = &recording.last;
    assert!(last.contains(r#""complete":true"#), "{last}");
    assert!(note.join("audio/0002.opus").is_file());
    println!("caught: a panic in the recorder, which went on in a second file");
}
