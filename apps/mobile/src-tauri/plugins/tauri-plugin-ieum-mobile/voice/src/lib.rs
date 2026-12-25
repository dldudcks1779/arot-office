//! The voice note recorder on a phone.
//!
//! What a recording does is decided in `ieum-voice-core`. The platform side
//! (Kotlin, Swift) opens microphones and shows notifications. This crate is what
//! lies between them: the loop the core asks for, its clock, the disk work and
//! the free space, all on threads of its own.

#[cfg(target_os = "android")]
mod android;
#[cfg(not(target_os = "android"))]
pub mod c_api;
pub mod clock;
mod disk;
pub mod driver;
pub mod registry;
pub mod sounds;
