//! The recordings there are, known by a number and never by an address: a late
//! call for one that is gone finds nothing and does no harm. Nothing here
//! panics outwards, so Kotlin and Swift may call it through thin doors.

use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};

use ieum_voice_core::machine::Event;
use ieum_voice_core::{Error, session};

use crate::clock;
use crate::driver::{Driver, Settings};
use crate::sounds;

/// Why something failed, as a word for the screen. Never a path, never the
/// system's message.
pub type Why = &'static str;
pub const DAMAGED: Why = "damaged";

/// The last number given out, and the recordings.
type Drivers = (i64, HashMap<i64, Arc<Driver>>);

static DRIVERS: LazyLock<Mutex<Drivers>> = LazyLock::new(Mutex::default);

fn drivers() -> MutexGuard<'static, Drivers> {
    DRIVERS.lock().unwrap_or_else(PoisonError::into_inner)
}

pub fn safely<T>(otherwise: T, work: impl FnOnce() -> T) -> T {
    catch_unwind(AssertUnwindSafe(work)).unwrap_or(otherwise)
}

fn word(e: &Error) -> Why {
    match e {
        Error::InUse => "in-use",
        Error::Closed => "closed",
        Error::Locked => "locked",
        Error::Io(_) => "disk",
        _ => DAMAGED,
    }
}

/// Recordings that are about to begin.
static STARTING: AtomicUsize = AtomicUsize::new(0);

struct Starting;

impl Starting {
    fn new() -> Self {
        STARTING.fetch_add(1, Ordering::SeqCst);
        Self
    }
}

impl Drop for Starting {
    fn drop(&mut self) {
        STARTING.fetch_sub(1, Ordering::SeqCst);
    }
}

/// A recording runs in this process, or is about to. One counts until it is
/// forgotten, whatever it says of itself.
pub fn recording() -> bool {
    STARTING.load(Ordering::SeqCst) > 0 || !drivers().1.is_empty()
}

/// `settings` is [`Settings`] as JSON.
pub fn start(dir: &str, settings: &str) -> Result<i64, Why> {
    safely(Err(DAMAGED), || {
        let _starting = Starting::new();
        sounds::make_way();
        let settings: Settings = serde_json::from_str(settings).map_err(|_| DAMAGED)?;
        let driver = Driver::start(Path::new(dir), &settings, Box::new(clock::system))
            .map_err(|e| word(&e))?;
        let mut all = drivers();
        all.0 += 1;
        let id = all.0;
        all.1.insert(id, Arc::new(driver));
        Ok(id)
    })
}

pub fn driver(id: i64) -> Option<Arc<Driver>> {
    drivers().1.get(&id).cloned()
}

/// Takes one of the core's events as JSON. `false`: not one of them, or the
/// recording is gone.
pub fn event(id: i64, json: &str) -> bool {
    safely(false, || {
        #[cfg(feature = "test-panic")]
        if let (Some(driver), r#"{"type":"test-panic"}"#) = (driver(id), json) {
            driver.fall();
            return true;
        }
        match (driver(id), serde_json::from_str::<Event>(json)) {
            (Some(driver), Ok(event)) => {
                driver.event(event);
                true
            }
            _ => false,
        }
    })
}

/// Lets go of a recording that has ended.
pub fn forget(id: i64) {
    safely((), || drop(drivers().1.remove(&id)));
}

/// A recorder is alive in the folder, or a recovery runs there.
pub fn in_use(dir: &str) -> bool {
    // When nobody can say, it is not touched.
    safely(true, || session::in_use(Path::new(dir)))
}

/// Ends a folder that no recorder writes any more and returns its
/// `session.json`.
pub fn recover(dir: &str) -> Result<String, Why> {
    safely(Err(DAMAGED), || {
        let session = session::recover(Path::new(dir)).map_err(|e| word(&e))?;
        serde_json::to_string(&session).map_err(|_| DAMAGED)
    })
}
