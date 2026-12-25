//! The files of voice notes on a phone, for the screens. What is in them, and when a folder may go,
//! is decided in `packages/voice-note/src/doc`; here are the disk and the person's documents.
//!
//! ```text
//! voice/sessions/<name>/   work folders ([`folders`]); the recorder writes `session.json` and sound
//! voice/open/              copies of the note files that are open ([`notes`])
//! voice/build/             a note file that is being put together
//! voice/places.json        which document a key means
//! voice/unwritten.json     which documents are being written, and from which copy
//! ```
//!
//! A note file is copied before it is read: a document of another app cannot be read in the middle,
//! and the engine and the player need a place of their own to read from. Sound never goes through the
//! web view when a note is saved.

pub mod folders;
pub mod notes;

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;

pub(crate) fn failed(e: io::Error) -> MobileError {
    let code = match e.kind() {
        io::ErrorKind::NotFound => "mobile.voice.gone",
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => "mobile.voice.diskFull",
        _ => "mobile.voice.disk",
    };
    // Never more than its kind: the message can name a file.
    MobileError::with_detail(MobileErrorCode::InternalError, code, e.kind().to_string())
}

pub(crate) fn refused(what: &str) -> MobileError {
    MobileError::new(MobileErrorCode::InvalidArgument, what)
}

/// The whole file or the old one, also after a power cut.
pub(crate) fn write_whole(path: &Path, bytes: &[u8]) -> MobileResult<()> {
    let half = path.with_extension("half");
    let write = || -> io::Result<()> {
        let mut file = File::create(&half)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&half, path)?;
        sync_folder_of(path)
    };
    write().map_err(failed)
}

/// Without this a file that was just made, or renamed, may be gone after a power cut.
pub(crate) fn sync_folder_of(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    if let Some(folder) = path.parent() {
        File::open(folder)?.sync_all()?;
    }
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}

#[cfg(test)]
mod tests;
