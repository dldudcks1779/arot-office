//! Whether the recorder or the engine is at work in a voice note's folder.
//!
//! On Android they run in processes of their own and hold a lock on a file there. On an iPhone they
//! are in the app, which must not be suspended with a lock on a file, so they are asked instead.

use std::io;
use std::path::Path;

/// Who can be at work in a folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Who {
    Recorder,
    Engine,
}

#[derive(Debug)]
pub enum Refused {
    InUse,
    Disk(io::Error),
}

pub use system::{Held, hold};

#[cfg(not(target_os = "ios"))]
mod system {
    use super::{Path, Refused, Who, io};
    use std::fs::{File, TryLockError};

    /// Keeps them out of the folder until it is dropped. On an iPhone it keeps nobody out: only the
    /// app could let one of them in meanwhile.
    pub struct Held(#[allow(dead_code)] Vec<File>);

    /// Refused while one of them is at work there.
    pub fn hold(folder: &Path, out: &[Who]) -> Result<Held, Refused> {
        let mut held = Vec::new();
        for who in out {
            let name = match who {
                Who::Recorder => "recorder.lock",
                Who::Engine => "hearing.lock",
            };
            let file = match File::open(folder.join(name)) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                other => other.map_err(Refused::Disk)?,
            };
            match file.try_lock() {
                Ok(()) => held.push(file),
                Err(TryLockError::WouldBlock) => return Err(Refused::InUse),
                Err(TryLockError::Error(e)) => return Err(Refused::Disk(e)),
            }
        }
        Ok(Held(held))
    }
}

#[cfg(target_os = "ios")]
mod system {
    use super::{Path, Refused, Who};

    pub struct Held(());

    pub fn hold(folder: &Path, out: &[Who]) -> Result<Held, Refused> {
        if out.iter().any(|who| is_at_work(*who, folder)) {
            Err(Refused::InUse)
        } else {
            Ok(Held(()))
        }
    }

    /// A build without voice notes has neither.
    #[cfg(not(ieum_voice))]
    fn is_at_work(_: Who, _: &Path) -> bool {
        false
    }

    #[cfg(ieum_voice)]
    fn is_at_work(who: Who, folder: &Path) -> bool {
        use std::ffi::{CStr, CString, c_char};

        // `ieum_voice.h` and `ieum_hear.h` describe them.
        unsafe extern "C" {
            fn ieum_voice_in_use(dir: *const c_char) -> bool;
            fn ieum_hear_now() -> *mut c_char;
            fn ieum_hear_free(text: *mut c_char);
        }
        match who {
            Who::Recorder => CString::new(folder.as_os_str().as_encoded_bytes())
                // SAFETY: a C string that lives as long as the call.
                .is_ok_and(|dir| unsafe { ieum_voice_in_use(dir.as_ptr()) }),
            Who::Engine => {
                // SAFETY: the string is ours until it is given back, which happens once.
                let now = unsafe {
                    let given = ieum_hear_now();
                    if given.is_null() {
                        return false;
                    }
                    let now = CStr::from_ptr(given).to_string_lossy().into_owned();
                    ieum_hear_free(given);
                    now
                };
                super::is_written_down(&now, folder)
            }
        }
    }
}

/// `now` is what the engine says about itself (`Worker::now` in `hear/src/worker.rs`).
#[cfg(any(target_os = "ios", test))]
#[cfg_attr(all(target_os = "ios", not(ieum_voice)), allow(dead_code))]
fn is_written_down(now: &str, folder: &Path) -> bool {
    let now: serde_json::Value = serde_json::from_str(now).unwrap_or_default();
    let session = folder.file_name().and_then(|name| name.to_str());
    session.is_some() && now["current"]["session"].as_str() == session
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_note_that_the_engine_is_at() {
        let now = r#"{"current":{"session":"a","redo":true},"waiting":[{"session":"b"}]}"#;
        assert!(is_written_down(now, Path::new("voice/sessions/a")));
        assert!(!is_written_down(now, Path::new("voice/sessions/b")));
        for nothing in ["{}", r#"{"current":null,"waiting":[]}"#] {
            assert!(!is_written_down(nothing, Path::new("voice/sessions/a")));
        }
    }
}
