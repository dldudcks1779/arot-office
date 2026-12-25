//! `ieum-voice-tool`: the sound work the app hands to a program of its own.
//! Files that came from elsewhere are decoded here, where a hostile one can
//! take down nothing but this process.
//!
//! ```text
//! probe    --in F                                what a file is
//! measure  --in F [--in G ...]                   exact lengths, in a row
//! range    --in F [--in G ...] --from-ms A --to-ms B
//!          [--format s16|f32] [--rate 16000]     samples on stdout, mono
//! convert  --in F [--speech S] [--opus O]        16 kHz s16 and/or Ogg Opus
//! convert  --pcm s16|f32 --rate R --channels C [--in F] [--speech S] [--opus O]
//!                                                the same from bare numbers
//! cut      --in F --to-ms B --out O              the beginning of an Ogg Opus file
//! recover  --dir D                               ends an abandoned session folder
//! mp3-head --in F --out O                        MP4 header that makes it seek exactly
//! ```
//!
//! After any `--in`, `--at N --len N` picks a run of bytes inside the file: a
//! sound inside a note. Files named by `--speech`, `--opus` and `--out` must not
//! exist yet. The answer is one line of JSON on stdout, except for `range`. A
//! failure is one line of JSON on stderr, `{"error","message"}`, which never
//! names a file, and an exit code (see [`Failure`]).

mod limit;

use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Mutex;

use ieum_voice_core::convert::{SPEECH_RATE, Sink, convert, to_s16};
use ieum_voice_core::formats::{self, Raw, Sound, Source};
use ieum_voice_core::mp3::Mp3;
use ieum_voice_core::range::range;
use ieum_voice_core::resample::scaled;
use ieum_voice_core::span::Span;
use ieum_voice_core::{Error, PER_MS, RATE, opus_file, session};
use serde_json::{Value, json};

#[global_allocator]
static MEMORY: limit::Limited = limit::Limited;

/// Exit codes. 0 is success.
#[derive(Debug, Clone, Copy)]
enum Failure {
    Usage = 2,
    Io = 3,
    Unsupported = 4,
    NeedsPlatform = 5,
    Damaged = 6,
    TooLong = 7,
    Closed = 8,
    /// Whoever read the output is gone.
    OutputClosed = 9,
    Memory = 10,
    Internal = 11,
    /// A recorder is alive in the folder.
    InUse = 12,
    /// Another program holds a file of the folder. Trying again later helps.
    Locked = 13,
    /// The kind of sound old phones recorded: `unsupported`, by its name.
    /// 14 is taken by the recorder.
    Amr = 15,
}

impl Failure {
    fn name(self) -> &'static str {
        match self {
            Failure::Usage => "usage",
            Failure::Io => "io",
            Failure::Unsupported => "unsupported",
            Failure::NeedsPlatform => "needs-platform",
            Failure::Damaged => "damaged",
            Failure::TooLong => "too-long",
            Failure::Closed => "closed",
            Failure::OutputClosed => "output-closed",
            Failure::Memory => "memory",
            Failure::Internal => "internal",
            Failure::InUse => "in-use",
            Failure::Locked => "locked",
            Failure::Amr => "amr",
        }
    }

    fn of(e: &Error) -> Self {
        match e {
            Error::Io(e) if e.kind() == io::ErrorKind::BrokenPipe => Failure::OutputClosed,
            Error::Io(_) => Failure::Io,
            Error::Unsupported => Failure::Unsupported,
            Error::NeedsPlatform => Failure::NeedsPlatform,
            Error::Damaged => Failure::Damaged,
            Error::TooLong => Failure::TooLong,
            Error::Closed => Failure::Closed,
            Error::InUse => Failure::InUse,
            Error::Locked => Failure::Locked,
        }
    }

    fn tell(self, message: &str) {
        // If not even this can be said, the exit code still says it.
        let _ = writeln!(
            io::stderr(),
            "{}",
            json!({ "error": self.name(), "message": message })
        );
    }
}

enum Stop {
    Usage(&'static str),
    Amr,
    Failed(Error),
}

impl From<Error> for Stop {
    fn from(e: Error) -> Self {
        Stop::Failed(e)
    }
}

impl From<io::Error> for Stop {
    fn from(e: io::Error) -> Self {
        Stop::Failed(Error::Io(e))
    }
}

type Answer = Result<Option<Value>, Stop>;

fn main() -> ExitCode {
    std::panic::set_hook(Box::new(|_| {
        leave(Failure::Internal, "the sound could not be read");
    }));
    let mut args = std::env::args_os().skip(1);
    let command = args.next().unwrap_or_default();
    let answer = Args::parse(args).and_then(|a| match command.to_str() {
        Some("probe") => probe(&a),
        Some("measure") => measure(&a),
        Some("range") => samples(&a),
        Some("convert") => convert_to(&a),
        Some("cut") => cut(&a),
        Some("recover") => recover(&a),
        Some("mp3-head") => mp3_head(&a),
        _ => Err(Stop::Usage("unknown command")),
    });
    let failure = match answer {
        Ok(None) => return ExitCode::SUCCESS,
        Ok(Some(value)) => match writeln!(io::stdout(), "{value}") {
            Ok(()) => return ExitCode::SUCCESS,
            Err(e) => Stop::from(e),
        },
        Err(stop) => stop,
    };
    let code = match failure {
        Stop::Usage(message) => {
            Failure::Usage.tell(message);
            Failure::Usage
        }
        Stop::Amr => {
            Failure::Amr.tell("AMR sound is not opened");
            Failure::Amr
        }
        Stop::Failed(e) => {
            let failure = Failure::of(&e);
            failure.tell(&e.to_string());
            failure
        }
    };
    ExitCode::from(code as u8)
}

// ---- arguments -------------------------------------------------------------

#[derive(Default)]
struct Input {
    path: PathBuf,
    at: Option<u64>,
    len: Option<u64>,
}

#[derive(Default)]
struct Args {
    inputs: Vec<Input>,
    dir: Option<PathBuf>,
    out: Option<PathBuf>,
    speech: Option<PathBuf>,
    opus: Option<PathBuf>,
    format: Option<String>,
    pcm: Option<String>,
    from_ms: Option<u64>,
    to_ms: Option<u64>,
    rate: Option<u32>,
    channels: Option<u32>,
}

impl Args {
    fn parse(mut args: impl Iterator<Item = OsString>) -> Result<Self, Stop> {
        let mut a = Args::default();
        while let Some(name) = args.next() {
            let value = args.next().ok_or(Stop::Usage("an option has no value"))?;
            let number = || {
                let n = value.to_str().and_then(|v| v.parse::<u64>().ok());
                n.ok_or(Stop::Usage("an option needs a whole number"))
            };
            let small =
                || u32::try_from(number()?).map_err(|_| Stop::Usage("a number is too large"));
            let last = a.inputs.last_mut();
            match name.to_str() {
                Some("--in") => a.inputs.push(Input {
                    path: value.into(),
                    ..Input::default()
                }),
                Some("--at") => last.ok_or(Stop::Usage("--at follows --in"))?.at = Some(number()?),
                Some("--len") => {
                    last.ok_or(Stop::Usage("--len follows --in"))?.len = Some(number()?)
                }
                Some("--dir") => a.dir = Some(value.into()),
                Some("--out") => a.out = Some(value.into()),
                Some("--speech") => a.speech = Some(value.into()),
                Some("--opus") => a.opus = Some(value.into()),
                Some("--format") => a.format = value.into_string().ok(),
                Some("--pcm") => a.pcm = Some(value.into_string().unwrap_or_default()),
                Some("--from-ms") => a.from_ms = Some(number()?),
                Some("--to-ms") => a.to_ms = Some(number()?),
                Some("--rate") => a.rate = Some(small()?),
                Some("--channels") => a.channels = Some(small()?),
                _ => return Err(Stop::Usage("unknown option")),
            }
        }
        Ok(a)
    }

    fn one(&self) -> Result<&Input, Stop> {
        match self.inputs.as_slice() {
            [one] => Ok(one),
            _ => Err(Stop::Usage("exactly one --in is needed")),
        }
    }
}

impl Input {
    fn open(&self) -> Result<Span, Stop> {
        let part = match (self.at, self.len) {
            (None, None) => None,
            (Some(at), Some(len)) => Some((at, len)),
            _ => return Err(Stop::Usage("--at and --len go together")),
        };
        Ok(Span::open(&self.path, part)?)
    }

    fn boxed(&self) -> Result<Box<dyn Source>, Stop> {
        Ok(Box::new(self.open()?))
    }
}

/// Files this run makes. They are taken away again when it fails, also when it
/// ends in the middle of something: see [`leave`].
#[derive(Default)]
struct Made;

static MADE: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

fn take_away() {
    // Not `lock`: the one who holds it may be the one who is leaving.
    if let Ok(mut made) = MADE.try_lock() {
        for path in made.drain(..) {
            let _ = fs::remove_file(path);
        }
    }
}

/// Ends the program from wherever it is.
fn leave(failure: Failure, message: &str) -> ! {
    failure.tell(message);
    take_away();
    std::process::exit(failure as i32)
}

impl Made {
    fn create(&mut self, path: &Path) -> io::Result<File> {
        let file = OpenOptions::new().write(true).create_new(true).open(path)?;
        if let Ok(mut made) = MADE.lock() {
            made.push(path.to_owned());
        }
        Ok(file)
    }

    fn keep(self) {
        if let Ok(mut made) = MADE.lock() {
            made.clear();
        }
    }
}

impl Drop for Made {
    fn drop(&mut self) {
        take_away();
    }
}

// ---- commands --------------------------------------------------------------

fn probe(a: &Args) -> Answer {
    match formats::probe(a.one()?.boxed()?) {
        Ok(info) => Ok(Some(serde_json::to_value(info).unwrap_or_default())),
        Err(Error::Unsupported) if formats::is_amr(&mut a.one()?.boxed()?) => Err(Stop::Amr),
        Err(e) => Err(e.into()),
    }
}

/// The exact length of every input in samples, and their rate.
fn lengths(a: &Args) -> Result<Vec<(u64, u32)>, Stop> {
    if a.inputs.is_empty() {
        return Err(Stop::Usage("at least one --in is needed"));
    }
    let one = |input: &Input| {
        let mut sound = formats::open(input.boxed()?, RATE)?;
        if let Some(n) = sound.length() {
            return Ok((n, sound.rate()));
        }
        let (mut n, mut x) = (0, Vec::new());
        while matches!(sound.read(&mut x), Ok(true)) {
            n += x.len() as u64;
            x.clear();
        }
        Ok((n, sound.rate()))
    };
    a.inputs.iter().map(one).collect()
}

fn measure(a: &Args) -> Answer {
    let mut seconds = 0f64;
    let mut start = 0u64;
    let mut sounds = Vec::new();
    for (samples, rate) in lengths(a)? {
        // As in `session.json`: no hole between them, however many there are.
        seconds += samples as f64 / f64::from(rate);
        let end = (seconds * 1000.0 + 1e-6).floor() as u64;
        sounds.push(json!({ "startMs": start, "durationMs": end - start }));
        start = end;
    }
    Ok(Some(json!({ "durationMs": start, "sounds": sounds })))
}

fn samples(a: &Args) -> Answer {
    let (Some(from), Some(to)) = (a.from_ms, a.to_ms) else {
        return Err(Stop::Usage("--from-ms and --to-ms are needed"));
    };
    let float = match a.format.as_deref() {
        None | Some("s16") => false,
        Some("f32") => true,
        Some(_) => return Err(Stop::Usage("--format is s16 or f32")),
    };
    let rate = a.rate.unwrap_or(SPEECH_RATE);
    if !(8_000..=48_000).contains(&rate) {
        return Err(Stop::Usage("--rate lies between 8000 and 48000"));
    }
    let lengths = lengths(a)?;
    let mut out = BufWriter::with_capacity(1 << 16, io::stdout().lock());
    let mut open = |i: usize| -> Result<Box<dyn Sound>, Error> {
        let input = a.inputs.get(i).ok_or(Error::Damaged)?;
        match input.boxed() {
            Ok(from) => formats::open(from, RATE),
            Err(Stop::Failed(e)) => Err(e),
            Err(_) => Err(Error::Damaged),
        }
    };
    range(&lengths, &mut open, rate, (from, to), &mut |x| {
        for v in x {
            if float {
                out.write_all(&v.to_le_bytes())?;
            } else {
                out.write_all(&to_s16(*v).to_le_bytes())?;
            }
        }
        Ok(())
    })?;
    out.flush()?;
    Ok(None)
}

fn convert_to(a: &Args) -> Answer {
    if a.speech.is_none() && a.opus.is_none() {
        return Err(Stop::Usage("--speech or --opus is needed"));
    }
    let mut sound: Box<dyn Sound> = match a.pcm.as_deref() {
        Some(kind @ ("s16" | "f32")) => {
            let (Some(rate), Some(channels)) = (a.rate, a.channels) else {
                return Err(Stop::Usage("--pcm needs --rate and --channels"));
            };
            let from: Box<dyn Read + Send> = match a.inputs.as_slice() {
                [] => Box::new(io::stdin()),
                _ => Box::new(a.one()?.open()?),
            };
            Box::new(Raw::new(from, kind == "f32", rate, channels)?)
        }
        Some(_) => return Err(Stop::Usage("--pcm is s16 or f32")),
        // Only the speech file: Opus decodes to its rate directly.
        None => formats::open(
            a.one()?.boxed()?,
            if a.opus.is_none() { SPEECH_RATE } else { RATE },
        )?,
    };
    let mut made = Made;
    let mut create = |path: &Option<PathBuf>| -> io::Result<Option<BufWriter<File>>> {
        let file = path.as_ref().map(|p| made.create(p)).transpose()?;
        Ok(file.map(|f| BufWriter::with_capacity(1 << 16, f)))
    };
    let (mut speech, mut opus) = (create(&a.speech)?, create(&a.opus)?);
    let sink = Sink::new(
        sound.rate(),
        speech.as_mut().map(|w| w as &mut dyn Write),
        opus.as_mut().map(|w| w as &mut dyn Write),
        10,
    )?;
    let done = convert(sound.as_mut(), sink)?;
    if let Some(w) = &opus {
        // This one becomes part of a note.
        w.get_ref().sync_all()?;
    }
    made.keep();
    Ok(Some(json!({
        "durationMs": scaled(done.samples, 1000, u64::from(sound.rate())),
        "sampleRate": sound.rate(),
        "channels": sound.channels(),
        "damaged": done.damaged,
    })))
}

fn cut(a: &Args) -> Answer {
    let (Some(to_ms), Some(path)) = (a.to_ms, &a.out) else {
        return Err(Stop::Usage("--to-ms and --out are needed"));
    };
    let from = a.one()?.open()?;
    let mut made = Made;
    let mut out = BufWriter::new(made.create(path)?);
    opus_file::cut(from, to_ms.saturating_mul(PER_MS), &mut out)?;
    out.flush()?;
    out.get_ref().sync_all()?;
    let length = opus_file::measure(File::open(path)?)?.samples;
    made.keep();
    Ok(Some(json!({ "durationMs": length / PER_MS })))
}

fn recover(a: &Args) -> Answer {
    let dir = a.dir.as_ref().ok_or(Stop::Usage("--dir is needed"))?;
    if !dir.is_dir() {
        return Err(io::Error::from(io::ErrorKind::NotFound).into());
    }
    let session = session::recover(dir)?;
    Ok(Some(serde_json::to_value(session).unwrap_or_default()))
}

fn mp3_head(a: &Args) -> Answer {
    let path = a.out.as_ref().ok_or(Stop::Usage("--out is needed"))?;
    let mut from = a.one()?.boxed()?;
    if formats::detect(&mut from)? != formats::Format::Mp3 {
        return Err(Error::Unsupported.into());
    }
    let sound = Mp3::open(from)?;
    let head = sound.mp4_head()?;
    let mut made = Made;
    let mut out = made.create(path)?;
    out.write_all(&head)?;
    out.flush()?;
    made.keep();
    let length = sound.length().unwrap_or(0);
    Ok(Some(json!({
        "bytes": head.len(),
        "durationMs": scaled(length, 1000, u64::from(sound.rate())),
    })))
}
