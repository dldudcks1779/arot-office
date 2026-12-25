//! The speech engine, and what of it is used here.

use std::thread::available_parallelism;

use transcribe_cpp::{
    Backend, CancelToken, DiarizeOptions, DiarizeSession, DiarizeSessionOptions, Error, Model,
    ModelOptions, RunOptions, Session, SessionOptions, TimestampKind, Transcript, TranscriptStyle,
    VadOptions, VadSession, VadSessionOptions,
};

use crate::Trouble;
use crate::detect;
use crate::heard::Stretch;
use crate::level::level;
use crate::models::{self, Models};
use crate::pieces::{Ear, Heard, Span};

/// Gives the sound part by part, and nothing when it is over.
pub type Parts<'a> = &'a mut dyn FnMut() -> Result<Option<Vec<f32>>, Trouble>;

/// What loads a model keeps it only as long as its result lives, so there is never
/// more than one large model in memory.
pub trait Engine: Send {
    fn voices(&mut self) -> Result<Box<dyn Voices>, Trouble>;
    /// `language`: one of the model's codes, or `None` to let it find out.
    fn words(&mut self, language: Option<&str>) -> Result<Box<dyn Ear>, Trouble>;
}

pub trait Voices {
    /// Who speaks when in one sound. The end of a stretch may lie behind the end of it.
    fn tell_apart(&mut self, parts: Parts) -> Result<Vec<Stretch>, Trouble>;
}

pub struct Speech {
    models: Models,
    stop: CancelToken,
}

fn threads() -> i32 {
    let cores = available_parallelism().map_or(1, usize::from);
    i32::try_from((cores / 2).clamp(1, 4)).unwrap_or(1)
}

fn trouble(e: Error) -> Trouble {
    match e {
        Error::Aborted { .. } => Trouble::Stopped,
        Error::OutputTruncated {
            partial: Some(partial),
            ..
        }
        | Error::OutputRepetition {
            partial: Some(partial),
            ..
        } => Trouble::Cut(Box::new(heard(*partial))),
        _ => Trouble::Engine,
    }
}

fn heard(result: Transcript) -> Heard {
    let stretches = result
        .segments
        .into_iter()
        .map(|s| (s.t0_ms, s.t1_ms, s.text));
    let words = result
        .words
        .into_iter()
        .map(|w| (w.t0_ms, w.t1_ms, w.text, w.seg_index));
    Heard {
        text: result.text,
        stretches: stretches.collect(),
        words: words.collect(),
    }
}

impl Speech {
    /// `stop` ends what the engine is doing at the moment.
    pub fn new(models: Models, stop: CancelToken) -> Self {
        Self { models, stop }
    }

    fn load(&self, model: &models::Model) -> Result<Model, Trouble> {
        let path = self.models.find(model).ok_or(Trouble::NoModel)?;
        let options = ModelOptions {
            backend: Backend::Cpu,
            ..Default::default()
        };
        Model::load_with(path, &options).map_err(|_| {
            if self.models.drop_damaged(model) {
                Trouble::NoModel
            } else {
                Trouble::Model
            }
        })
    }
}

impl Engine for Speech {
    fn voices(&mut self) -> Result<Box<dyn Voices>, Trouble> {
        let model = self.load(&models::DIARIZE)?;
        let mut session = model
            .diarize_session_with(&DiarizeSessionOptions {
                n_threads: threads(),
            })
            .map_err(trouble)?;
        session.set_cancel_token(&self.stop);
        Ok(Box::new(session))
    }

    fn words(&mut self, language: Option<&str>) -> Result<Box<dyn Ear>, Trouble> {
        let detector = self.load(&models::DETECT)?;
        let model = self.load(&models::TRANSCRIBE)?;
        let detector = detector
            .vad_session_with(&VadSessionOptions { n_threads: 1 })
            .map_err(trouble)?;
        let options = SessionOptions {
            n_threads: threads(),
            ..Default::default()
        };
        let mut session = model.session_with(&options).map_err(trouble)?;
        session.set_cancel_token(&self.stop);
        let how = RunOptions {
            timestamps: TimestampKind::Word,
            // Fillers and words said twice are left out.
            transcript_style: TranscriptStyle::Clean,
            language: language.map(str::to_owned),
            ..Default::default()
        };
        Ok(Box::new(Words {
            detector,
            session,
            how,
        }))
    }
}

impl Voices for DiarizeSession {
    fn tell_apart(&mut self, parts: Parts) -> Result<Vec<Stretch>, Trouble> {
        let mut stream = self.stream(&DiarizeOptions::default()).map_err(trouble)?;
        while let Some(part) = parts()? {
            stream.feed(&part).map_err(trouble)?;
        }
        let found = stream.flush().map_err(trouble)?.segments;
        let time = |ms: i64| u64::try_from(ms).unwrap_or(0);
        let stretches = found.into_iter().map(|s| Stretch {
            voice: s.speaker_id,
            start_ms: time(s.t0_ms),
            end_ms: time(s.t1_ms),
        });
        Ok(stretches.collect())
    }
}

struct Words {
    detector: VadSession,
    session: Session,
    how: RunOptions,
}

impl Ear for Words {
    fn transcribe(&mut self, pcm: &[f32]) -> Result<Heard, Trouble> {
        self.session.run(pcm, &self.how).map(heard).map_err(trouble)
    }

    fn find_speech(&mut self, pcm: &[f32]) -> Result<Vec<Span>, Trouble> {
        if pcm.is_empty() {
            return Ok(Vec::new());
        }
        let options = VadOptions {
            threshold: detect::THRESHOLD,
            min_speech_ms: detect::MIN_SPEECH_MS,
            min_silence_ms: detect::MIN_SILENCE_MS,
            speech_pad_ms: detect::PAD_MS,
            ..Default::default()
        };
        let found = self.detector.run(&level(pcm), &options).map_err(trouble)?;
        let segments = found
            .segments
            .iter()
            .map(|s| (s.start_sample, s.end_sample));
        Ok(detect::spans(segments, pcm.len()))
    }
}
