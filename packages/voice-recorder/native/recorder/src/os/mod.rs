//! What differs between the systems: clocks, the channel to the app, starting a
//! program that outlives its parent, keeping the computer awake, and hearing
//! that it is going down.

#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use windows::*;

#[cfg(unix)]
mod unix;
#[cfg(unix)]
pub use unix::*;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;

use std::io::{Read, Write};
use std::sync::Arc;

/// One end of a conversation with an app.
pub struct Connection {
    pub reader: Box<dyn Read + Send>,
    pub writer: Box<dyn Write + Send>,
    /// Makes a read that waits return.
    pub hang_up: Arc<dyn Fn() + Send + Sync>,
    /// The process at the other end, as the system says.
    pub pid: Option<u32>,
}

/// What the app may have to say about the computer's sleep.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerStatus {
    /// The system has agreed not to go to sleep by itself. `false` while nothing
    /// is recorded, and where it does not let itself be asked.
    pub awake: bool,
    /// Runs on the battery now.
    pub battery: bool,
    /// The screen is kept on, because this computer would sleep without it.
    pub screen_kept_on: bool,
}

/// A name that nobody can guess, so that nobody can be there first.
pub fn random_name() -> std::io::Result<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| std::io::ErrorKind::Other)?;
    let hex = bytes.iter().map(|b| format!("{b:02x}"));
    Ok(hex.collect())
}
