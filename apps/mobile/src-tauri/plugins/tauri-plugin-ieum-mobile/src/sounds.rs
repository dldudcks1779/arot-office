//! Sound files from elsewhere, for the app: taking one into a note, and stretches
//! of any sound for the player.
//!
//! The work is in `voice/src/sounds.rs`, in a library of its own that survives a
//! broken file. On Android it runs in another process (`VoiceSoundsService`), on
//! an iPhone in the app.

use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

/// Where the picked file waits inside the folder of its note.
pub const PICKED: &str = "audio/picked";

/// What a note says about its sound.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prepared {
    /// In the note's folder: `audio/0001.m4a`.
    pub file: String,
    pub duration_ms: u64,
    /// Part of the file could not be read. What could be is there.
    pub damaged: bool,
}

/// `whole` is 0 when nobody can say it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Progress {
    pub done: u64,
    pub whole: u64,
}

/// A stretch of a sound, in times of its own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundStretch {
    /// Where it lies in the app's data.
    pub file: String,
    /// The first of its bytes in the file and how many there are: a sound inside a note.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub length: Option<u64>,
    pub from_ms: u64,
    pub to_ms: u64,
}

/// Why it did not work, as a word for the screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SoundRefusal {
    /// This build has no voice notes.
    NotAvailable,
    /// On an iPhone, while it records.
    Recording,
    /// No sound, or a kind that is not opened.
    NotASound,
    /// The sound of old phones and of calls, which is not opened.
    Amr,
    /// Locked by its seller.
    Drm,
    /// A sound file without any sound in it.
    Empty,
    /// Nothing can be read from it.
    Damaged,
    /// The phone has no decoder for it.
    NoDecoder,
    TooLong,
    Disk,
    Gone,
    Stopped,
    /// On Android, the system ended the process that opens sound files for its memory.
    Memory,
    #[serde(other)]
    Failed,
}

impl fmt::Display for SoundRefusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.serialize(f)
    }
}

impl std::error::Error for SoundRefusal {}

pub type Answer<T> = Result<T, SoundRefusal>;

/// Every call waits until it is done.
pub trait NativeSoundsBridge: Send + Sync {
    /// Whether sound files can be opened now.
    fn ready(&self) -> Answer<()>;
    /// Copies a file that the person picked to a place in the app's cache. Before less than `spare`
    /// bytes are free it ends with [`SoundRefusal::Disk`]. Then there may be something left.
    fn copy(&self, uri: &str, to: &Path, spare: u64) -> Answer<u64>;
    /// Ends a copy, also one that nobody waits for any more.
    fn stop_copy(&self, to: &Path);
    /// Takes the file [`PICKED`] of a note's folder into the note. On any refusal nothing of it is left.
    fn prepare(&self, folder: &Path) -> Answer<Prepared>;
    /// How far [`Self::prepare`] is.
    fn progress(&self) -> Progress;
    /// Ends [`Self::prepare`] for a folder, also when it has not begun yet.
    fn stop(&self, folder: &Path);
    /// Writes a stretch as a WAV file. `data` is the app's data folder.
    fn play(&self, data: &Path, what: &SoundStretch, to: &Path) -> Answer<()>;
}

#[derive(Deserialize)]
struct Said<T> {
    ok: Option<T>,
    why: Option<SoundRefusal>,
}

/// Reads what the library says: `{"ok":…}` or `{"why":"…"}`.
pub fn read_answer<T: DeserializeOwned>(text: &str) -> Answer<T> {
    let said: Said<T> = serde_json::from_str(text).map_err(|_| SoundRefusal::Failed)?;
    said.ok.ok_or(said.why.unwrap_or(SoundRefusal::Failed))
}

/// As [`read_answer`] when there is nothing to say but that it is done.
pub fn read_done(text: &str) -> Answer<()> {
    let said: Said<()> = serde_json::from_str(text).map_err(|_| SoundRefusal::Failed)?;
    said.why.map_or(Ok(()), Err)
}

/// For builds without voice notes, and for tests: refuses, or says what it is given.
#[derive(Default)]
pub struct HostSoundsBridge {
    pub prepared: Mutex<Option<Prepared>>,
    /// The bytes a player gets.
    pub wav: Mutex<Option<Vec<u8>>>,
    /// Copies in its way; without one it refuses.
    pub copies: Option<Copies>,
    /// The folders and the copies that were stopped.
    pub stopped: Mutex<Vec<PathBuf>>,
}

/// Copies a file: where from, where to, and how many bytes are left free.
pub type Copies = Arc<dyn Fn(&str, &Path, u64) -> Answer<u64> + Send + Sync>;

impl NativeSoundsBridge for HostSoundsBridge {
    fn ready(&self) -> Answer<()> {
        self.copies
            .as_ref()
            .map(drop)
            .ok_or(SoundRefusal::NotAvailable)
    }

    fn copy(&self, uri: &str, to: &Path, spare: u64) -> Answer<u64> {
        let copies = self.copies.as_ref().ok_or(SoundRefusal::NotAvailable)?;
        copies(uri, to, spare)
    }

    fn stop_copy(&self, to: &Path) {
        self.stopped.lock().unwrap().push(to.to_path_buf());
    }

    fn prepare(&self, _: &Path) -> Answer<Prepared> {
        let prepared = self.prepared.lock().unwrap().clone();
        prepared.ok_or(SoundRefusal::NotAvailable)
    }

    fn progress(&self) -> Progress {
        Progress::default()
    }

    fn stop(&self, folder: &Path) {
        self.stopped.lock().unwrap().push(folder.to_path_buf());
    }

    fn play(&self, _: &Path, _: &SoundStretch, to: &Path) -> Answer<()> {
        let wav = self.wav.lock().unwrap().clone();
        let wav = wav.ok_or(SoundRefusal::NotAvailable)?;
        std::fs::write(to, wav).map_err(|_| SoundRefusal::Disk)
    }
}

/// Bytes the app may still write where `dir` lies, or `None` when the system does not say.
#[cfg(unix)]
pub fn free_space(dir: &Path) -> Option<u64> {
    use std::ffi::CString;
    use std::mem::MaybeUninit;
    use std::os::unix::ffi::OsStrExt;

    let path = CString::new(dir.as_os_str().as_bytes()).ok()?;
    let mut stat = MaybeUninit::<libc::statvfs>::uninit();
    // SAFETY: `path` is a C string, and `stat` is read only after success.
    let stat = unsafe {
        if libc::statvfs(path.as_ptr(), stat.as_mut_ptr()) != 0 {
            return None;
        }
        stat.assume_init()
    };
    #[allow(clippy::useless_conversion, clippy::unnecessary_cast)] // Phones of 32 bits.
    Some((stat.f_bavail as u64).saturating_mul(stat.f_frsize as u64))
}

/// No phone: only tests come here.
#[cfg(not(unix))]
pub fn free_space(_: &Path) -> Option<u64> {
    Some(u64::MAX / 2)
}

/// Copies with the file plugin. The library for sounds is part of the iPhone app and is called at once.
#[cfg(all(target_os = "ios", ieum_voice))]
pub struct LinkedSoundsBridge {
    pub copies: Copies,
    pub stop_copies: Arc<dyn Fn(&Path) + Send + Sync>,
}

#[cfg(all(target_os = "ios", ieum_voice))]
mod linked {
    use super::{
        Answer, LinkedSoundsBridge, NativeSoundsBridge, Path, Prepared, Progress, SoundRefusal,
        SoundStretch, read_answer, read_done,
    };
    use std::ffi::{CStr, CString, c_char};

    // `voice/src/c_api.rs`
    unsafe extern "C" {
        fn ieum_sounds_prepare(folder: *const c_char) -> *mut c_char;
        fn ieum_sounds_progress() -> *mut c_char;
        fn ieum_sounds_stop(folder: *const c_char);
        fn ieum_sounds_recording() -> bool;
        fn ieum_sounds_play(
            data: *const c_char,
            what: *const c_char,
            to: *const c_char,
        ) -> *mut c_char;
        fn ieum_voice_free(text: *mut c_char);
    }

    fn take(text: *mut c_char) -> String {
        if text.is_null() {
            return String::new();
        }
        // SAFETY: the library gives C strings that live until they are given back, which is here.
        unsafe {
            let taken = CStr::from_ptr(text).to_string_lossy().into_owned();
            ieum_voice_free(text);
            taken
        }
    }

    fn text(s: &str) -> Answer<CString> {
        CString::new(s).map_err(|_| SoundRefusal::Failed)
    }

    fn path(p: &Path) -> Answer<CString> {
        text(p.to_str().ok_or(SoundRefusal::Failed)?)
    }

    impl NativeSoundsBridge for LinkedSoundsBridge {
        fn ready(&self) -> Answer<()> {
            // SAFETY: it takes nothing.
            if unsafe { ieum_sounds_recording() } {
                Err(SoundRefusal::Recording)
            } else {
                Ok(())
            }
        }

        fn copy(&self, uri: &str, to: &Path, spare: u64) -> Answer<u64> {
            (self.copies)(uri, to, spare)
        }

        fn stop_copy(&self, to: &Path) {
            (self.stop_copies)(to);
        }

        fn prepare(&self, folder: &Path) -> Answer<Prepared> {
            let folder = path(folder)?;
            // SAFETY: a C string that outlives the call.
            read_answer(&take(unsafe { ieum_sounds_prepare(folder.as_ptr()) }))
        }

        fn progress(&self) -> Progress {
            // SAFETY: it takes nothing.
            let said = take(unsafe { ieum_sounds_progress() });
            serde_json::from_str(&said).unwrap_or_default()
        }

        fn stop(&self, folder: &Path) {
            if let Ok(folder) = path(folder) {
                // SAFETY: a C string that outlives the call.
                unsafe { ieum_sounds_stop(folder.as_ptr()) };
            }
        }

        fn play(&self, data: &Path, what: &SoundStretch, to: &Path) -> Answer<()> {
            let what = serde_json::to_string(what).map_err(|_| SoundRefusal::Failed)?;
            let (data, what, to) = (path(data)?, text(&what)?, path(to)?);
            // SAFETY: C strings that outlive the call.
            let said = unsafe { ieum_sounds_play(data.as_ptr(), what.as_ptr(), to.as_ptr()) };
            read_done(&take(said))
        }
    }
}
