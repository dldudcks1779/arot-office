//! What Kotlin and Swift may ask, in strings and without a panic: one worker for
//! the whole process, made by [`open`].

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::Duration;

use crate::engine::Speech;
use crate::job::Job;
use crate::models::{Accepted, Models};
use crate::worker::{Rest, Worker};

struct Hearing {
    models: Models,
    worker: Worker,
}

static HEARING: OnceLock<Hearing> = OnceLock::new();

/// `voice` is the folder `voice` in the app's data. Only the first call counts.
pub fn open(voice: &str) {
    let voice = PathBuf::from(voice);
    safely((), || {
        HEARING.get_or_init(|| Hearing {
            models: Models::new(&voice),
            worker: Worker::new(voice.clone(), |stop| {
                Box::new(Speech::new(Models::new(&voice), stop))
            }),
        });
    });
}

pub fn safely<T>(otherwise: T, work: impl FnOnce() -> T) -> T {
    catch_unwind(AssertUnwindSafe(work)).unwrap_or(otherwise)
}

fn with<T>(otherwise: T, work: impl FnOnce(&Hearing) -> T) -> T {
    safely(None, || HEARING.get().map(work)).unwrap_or(otherwise)
}

fn is_session(id: &str) -> bool {
    (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// Puts a [`Job`] into the line, or returns the word that says why not: `damaged`, `no-model`.
pub fn hear(job: &str) -> Option<&'static str> {
    with(Some("not-available"), |h| {
        let Ok(job) = serde_json::from_str::<Job>(job) else {
            return Some("damaged");
        };
        if !is_session(&job.session) || job.run.is_empty() || job.duration_ms == 0 {
            return Some("damaged");
        }
        if h.models.state()["missing"]
            .as_array()
            .is_none_or(|m| !m.is_empty())
        {
            return Some("no-model");
        }
        h.worker.add(job);
        None
    })
}

/// An empty `session` means all of them.
pub fn stop(session: &str, why: &str) {
    with((), |h| {
        h.worker.stop(Some(session).filter(|s| !s.is_empty()), why)
    });
}

/// `pause`, `let-go`, or anything else to go on.
pub fn rest(how: &str) {
    let rest = match how {
        "pause" => Rest::Pause,
        "let-go" => Rest::LetGo,
        _ => Rest::No,
    };
    with((), |h| h.worker.rest(rest));
}

pub fn next(wait: Duration) -> String {
    with(String::new(), |h| h.worker.next(wait))
}

/// [`Worker::now`], and what there is of the models: `models` is [`Models::state`].
pub fn now() -> String {
    with("{}".into(), |h| {
        let mut now = h.worker.now();
        now["models"] = h.models.state();
        now.to_string()
    })
}

/// A download of the models begins.
pub fn fetch_begins() {
    with((), |h| h.models.begin());
}

/// Takes a fetched model into use, and says what to do next.
pub fn accept(file: &str, went_on: bool) -> Accepted {
    with(Accepted::Damaged, |h| h.models.accept(file, went_on))
}

/// Deletes the models. What is being written down ends, with the word `no-model`.
pub fn remove_models() -> bool {
    with(false, |h| {
        h.worker.stop(None, "no-model");
        h.models.remove()
    })
}

/// Whether this processor has the instructions the engine was built for. Without
/// them it would end the process. Nothing else here may be called then.
pub fn can_hear() -> bool {
    #[cfg(target_arch = "aarch64")]
    {
        std::arch::is_aarch64_feature_detected!("dotprod")
            && std::arch::is_aarch64_feature_detected!("fp16")
    }
    #[cfg(not(target_arch = "aarch64"))]
    {
        cfg!(target_pointer_width = "64")
    }
}
