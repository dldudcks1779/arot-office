//! The sound side of the voice notes, shared by the desktop recorder, the
//! Android service and the iPhone app.
//!
//! Nothing here starts a thread or reads a clock: whoever calls passes the
//! time in, and runs the disk work it is handed ([`recorder::SyncJob`]) where
//! it likes. Nothing here panics on purpose either, so the crate is safe to
//! call from JNI and C and with `panic = "abort"`.
//!
//! * [`recorder::Recorder`] writes a session folder while the microphone runs.
//! * [`machine::Machine`] decides what a break, a sleep or an answer means.
//! * [`session`] is `session.json`, and opens a folder again after a crash.
//! * [`range`], [`convert`], [`formats`] and [`mp3`] read sounds back.

pub mod clock;
pub mod codec;
pub mod convert;
mod disk;
mod error;
pub mod formats;
pub mod machine;
mod mixer;
pub mod mp3;
pub mod ogg;
pub mod opus_file;
pub mod range;
pub mod recorder;
pub mod resample;
pub mod session;
pub mod span;
pub mod speech;
pub mod system;

pub use error::{Error, Result};

/// The rate of everything the recorder counts and writes.
pub const RATE: u32 = 48_000;
/// Samples of [`RATE`] in one millisecond of note time.
pub const PER_MS: u64 = RATE as u64 / 1000;
