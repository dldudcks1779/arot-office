//! Writes voice notes down on a phone: who speaks when, then what is said, and
//! whether two of the voices are one person.
//!
//! The same work as `packages/speech` does on a computer, with the same models
//! and the same rules, so that a note comes out alike on both. No sound and no
//! word leaves the phone. The platform side (Kotlin, Swift) fetches the models,
//! keeps the process alive and says when to rest or to stop; everything else is
//! here.

pub mod alike;
#[cfg(target_os = "android")]
mod android;
#[cfg(not(target_os = "android"))]
pub mod c_api;
pub mod detect;
pub mod door;
pub mod engine;
pub mod heard;
pub mod job;
pub mod level;
pub mod models;
pub mod pieces;
pub mod sound;
pub mod worker;

/// What ends a piece of work. None of it names a file or quotes what was said.
#[derive(Debug)]
pub enum Trouble {
    /// The engine stopped in the middle; this is what it had.
    Cut(Box<pieces::Heard>),
    /// The engine failed on this sound.
    Engine,
    /// A model is not there.
    NoModel,
    /// A model cannot be loaded.
    Model,
    /// The sound cannot be read.
    Sound,
    /// What was heard cannot be written.
    Disk,
    /// Somebody asked for it (`worker.rs` knows who and why).
    Stopped,
}
