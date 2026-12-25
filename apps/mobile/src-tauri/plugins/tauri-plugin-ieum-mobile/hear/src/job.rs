//! One note: who speaks when in all of it, then what is said from where the last
//! run ended. Everything that is done is in its file at once, so a job that was
//! stopped loses at most one piece.
//!
//! Whether two of the voices are one person is found out when it is asked for, in
//! a job of its own after the text (`alike: "only"`) or before the words of a text
//! that is shown only when it is complete (`"first"`). A note is done without it:
//! when that fails there is no such record, and the job still ends well.

use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;
use std::time::{Duration, Instant};

use serde::Deserialize;

use crate::Trouble;
use crate::alike::{self, Comparison, Plan};
use crate::engine::{Engine, Voices};
use crate::heard::{self, HeardFile, Stretch};
use crate::level::Leveller;
use crate::models;
use crate::pieces::{Note, next_piece};
use crate::sound::{PER_MS, Sound, Sounds};

/// Each feed gives back every turn so far, so a long sound is fed in large parts.
const FEED_MS: u64 = 30_000;
/// The longest the voices are compared, without the time it rests. What was found until then counts.
const ALIKE_LIMIT: Duration = Duration::from_secs(120);

/// When it is found out which voices are one person.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Alike {
    First,
    /// Nothing else is done.
    Only,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    /// The folder `sessions/<session>`.
    pub session: String,
    /// Into `redo.json` instead of `heard.json`.
    #[serde(default)]
    pub redo: bool,
    /// Random: it names this result in the ids made from it.
    pub run: String,
    pub sounds: Vec<Sound>,
    pub duration_ms: u64,
    /// The times at which the recording was interrupted.
    #[serde(default)]
    pub gaps: Vec<u64>,
    /// `auto`, or a code. One the model does not know is `auto`.
    pub language: String,
    /// Where the words begin. Not looked at when there is a file to go on with.
    #[serde(default)]
    pub from_ms: u64,
    #[serde(default)]
    pub alike: Option<Alike>,
}

impl Job {
    /// Nobody waits for it and nobody has to know about it: the note has its text.
    pub fn is_quiet(&self) -> bool {
        self.alike == Some(Alike::Only)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Voices,
    Words,
    Alike,
}

impl Step {
    pub fn word(self) -> &'static str {
        match self {
            Step::Voices => "voices",
            Step::Words => "words",
            Step::Alike => "alike",
        }
    }
}

/// Whoever may tell a job to rest or to end.
pub trait Control {
    /// Waits while the job is to rest. An error when it is to end or to let go of its models.
    fn go_on(&self) -> Result<(), Trouble>;
    fn reached(&self, step: Step, at_ms: u64);
}

/// `voice` is the folder `voice` in the app's data.
pub fn run(
    job: &Job,
    voice: &Path,
    engine: &mut dyn Engine,
    control: &dyn Control,
) -> Result<(), Trouble> {
    #[cfg(feature = "test-panic")]
    #[allow(clippy::panic)]
    if job.run == "test-panic" {
        panic!("a test asked for it");
    }
    let data = voice.parent().ok_or(Trouble::Sound)?;
    let name = if job.redo { "redo.json" } else { "heard.json" };
    let session = voice.join("sessions").join(&job.session);
    let mut file = HeardFile::open(&session.join(name))?;
    let mut sounds = Sounds::new(data, &job.sounds)?;
    if job.is_quiet() {
        let stretches = file
            .stretches
            .take()
            .or_else(|| heard::kept_voices(&session));
        return find_alike(&mut file, stretches, &mut sounds, engine, control);
    }
    if !file.progress.begun {
        file.start(&job.run, job.from_ms)?;
    }
    if !file.progress.voices {
        control.reached(Step::Voices, 0);
        let mut ear = engine.voices()?;
        let mut stretches = tell_apart(ear.as_mut(), job.duration_ms, &mut |from, to| {
            control.go_on()?;
            control.reached(Step::Voices, from);
            sounds.read(from, to)
        })?;
        for stretch in &mut stretches {
            stretch.end_ms = stretch.end_ms.min(job.duration_ms);
        }
        stretches.retain(|s| s.start_ms < s.end_ms);
        stretches.sort_by_key(|s| s.start_ms);
        file.voices(&stretches)?;
    }
    if job.alike == Some(Alike::First) {
        let stretches = file.stretches.take();
        find_alike(&mut file, stretches, &mut sounds, engine, control)?;
    }
    if file.progress.next_ms >= job.duration_ms {
        return Ok(());
    }
    control.reached(Step::Words, file.progress.next_ms);
    let language = models::language(&job.language);
    let mut ear = engine.words(language)?;
    let note = Note {
        duration_ms: job.duration_ms,
        gaps: &job.gaps,
        skip_silence: language.is_some(),
    };
    while file.progress.next_ms < job.duration_ms {
        let at = file.progress.next_ms;
        control.go_on()?;
        control.reached(Step::Words, at);
        match next_piece(
            &note,
            at,
            &mut |from, to| sounds.read(from, to),
            ear.as_mut(),
        ) {
            Ok(piece) => file.piece(&piece)?,
            // To rest at once the piece was given up. It is heard again, unless the job is to end.
            Err(Trouble::Stopped) => control.go_on()?,
            Err(other) => return Err(other),
        }
    }
    control.reached(Step::Words, job.duration_ms);
    Ok(())
}

/// Who speaks when in a sound of this length, of which `read` gives any part.
fn tell_apart(
    ear: &mut dyn Voices,
    duration_ms: u64,
    read: &mut dyn FnMut(u64, u64) -> Result<Vec<f32>, Trouble>,
) -> Result<Vec<Stretch>, Trouble> {
    let mut leveller = Leveller::default();
    let (mut at, mut ended) = (0, false);
    ear.tell_apart(&mut || {
        if at < duration_ms {
            let to = duration_ms.min(at + FEED_MS);
            let part = read(at, to)?;
            at = to;
            return Ok(Some(leveller.push(&part)));
        }
        let rest = if ended { None } else { Some(leveller.end()) };
        ended = true;
        Ok(rest)
    })
}

/// Writes down which voices are one person. An error only when the job is to end or to let go.
fn find_alike(
    file: &mut HeardFile,
    stretches: Option<Vec<Stretch>>,
    sounds: &mut Sounds,
    engine: &mut dyn Engine,
    control: &dyn Control,
) -> Result<(), Trouble> {
    let Some(stretches) = stretches.filter(|_| !file.progress.alike) else {
        return Ok(());
    };
    control.reached(Step::Alike, 0);
    let groups = match alike::plan(&stretches) {
        None => Vec::new(),
        Some(plan) => {
            let compare = || compare(&plan, sounds, engine, control);
            match catch_unwind(AssertUnwindSafe(compare)) {
                Ok(Ok(compared)) => alike::groups_of(&plan.pairs, &compared, &stretches),
                Ok(Err(Trouble::Stopped)) => return Err(Trouble::Stopped),
                Ok(Err(_)) | Err(_) => return Ok(()),
            }
        }
    };
    // Whatever else the disk does not take is told of as ever.
    let _ = file.alike(&groups);
    Ok(())
}

/// An error when not a single pair came to an answer, or when something is wrong with the sound.
fn compare(
    plan: &Plan,
    sounds: &mut Sounds,
    engine: &mut dyn Engine,
    control: &dyn Control,
) -> Result<Vec<Comparison>, Trouble> {
    let mut spent = Duration::ZERO;
    let mut ear = engine.voices()?;
    // A voice is in several pairs and read once.
    let mut read: HashMap<i32, Vec<Vec<f32>>> = HashMap::new();
    let mut compared = Vec::new();
    for (pair, (a, b)) in plan.pairs.iter().enumerate() {
        let [found_a, found_b] = loop {
            control.go_on()?;
            if spent >= ALIKE_LIMIT {
                return Ok(compared);
            }
            let begun = Instant::now();
            for voice in [a, b] {
                if !read.contains_key(voice) {
                    let clips = plan.clips[voice].iter().map(|clip| {
                        let spans = clip.iter().map(|(from, to)| sounds.read(*from, *to));
                        Ok(spans.collect::<Result<Vec<_>, Trouble>>()?.concat())
                    });
                    let clips = clips.collect::<Result<Vec<_>, Trouble>>()?;
                    read.insert(*voice, clips);
                }
            }
            let (sound, places) = alike::by_turns([&read[a], &read[b]]);
            let length = (sound.len() / PER_MS) as u64;
            let found = tell_apart(ear.as_mut(), length, &mut |from, to| {
                Ok(sound[from as usize * PER_MS..to as usize * PER_MS].to_vec())
            });
            spent += begun.elapsed();
            match found {
                Ok(found) => break places.map(|own| alike::heard_in(&own, &found)),
                // To rest at once the pair was given up, and is heard again.
                Err(Trouble::Stopped) => {}
                Err(other) => return Err(other),
            }
        };
        let (a, b) = (found_a, found_b);
        compared.push(Comparison { pair, a, b });
    }
    Ok(compared)
}
