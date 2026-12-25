//! What Swift calls: `ios-voice/Sources/CIeumVoice/include/ieum_voice.h`
//! describes each function. Strings given out are freed with
//! [`ieum_voice_free`].

use std::ffi::{CStr, CString, c_char};
use std::ptr;
use std::time::Duration;

use ieum_voice_core::machine::LOW_AT_START;

use crate::clock;
use crate::driver::Next;
use crate::registry::{self, DAMAGED, Why, safely};
use crate::sounds::door;

/// # Safety
/// `s` is null or a C string that lives as long as the caller's call.
unsafe fn text<'a>(s: *const c_char) -> Option<&'a str> {
    if s.is_null() {
        return None;
    }
    // SAFETY: what this function asks of its caller.
    unsafe { CStr::from_ptr(s) }.to_str().ok()
}

fn give(s: &str) -> *mut c_char {
    CString::new(s).map_or(ptr::null_mut(), CString::into_raw)
}

/// # Safety
/// `to` is null or may be written to.
unsafe fn tell(to: *mut *mut c_char, why: Why) {
    if !to.is_null() {
        // SAFETY: what this function asks of its caller.
        unsafe { *to = give(why) };
    }
}

/// # Safety
/// `dir` and `settings` are C strings; `why` is null or may be written to.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_voice_start(
    dir: *const c_char,
    settings: *const c_char,
    why: *mut *mut c_char,
) -> i64 {
    // SAFETY: the caller's promise.
    let (dir, settings) = unsafe { (text(dir), text(settings)) };
    let begun = match (dir, settings) {
        (Some(dir), Some(settings)) => registry::start(dir, settings),
        _ => Err(DAMAGED),
    };
    begun.unwrap_or_else(|word| {
        // SAFETY: the caller's promise.
        unsafe { tell(why, word) };
        0
    })
}

/// # Safety
/// `pcm` points to `count` values.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_voice_sound(
    id: i64,
    number: u64,
    pcm: *const i16,
    count: usize,
    rate: u32,
    channels: u16,
    boot_ms: i64,
) {
    if pcm.is_null() {
        return;
    }
    // SAFETY: the caller's promise, and `pcm` is not null.
    let samples = unsafe { std::slice::from_raw_parts(pcm, count) };
    safely((), || {
        if let Some(driver) = registry::driver(id) {
            driver.sound(number, samples.to_vec(), rate, channels, boot_ms);
        }
    });
}

/// # Safety
/// `json` is a C string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_voice_event(id: i64, json: *const c_char) -> bool {
    // SAFETY: the caller's promise.
    unsafe { text(json) }.is_some_and(|json| registry::event(id, json))
}

#[unsafe(no_mangle)]
pub extern "C" fn ieum_voice_next(id: i64, wait_ms: u64) -> *mut c_char {
    safely(ptr::null_mut(), || {
        let Some(driver) = registry::driver(id) else {
            return ptr::null_mut();
        };
        match driver.next(Duration::from_millis(wait_ms)) {
            Next::Line(line) => give(&line),
            Next::Nothing => give(""),
            Next::Ended => ptr::null_mut(),
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn ieum_voice_status(id: i64) -> *mut c_char {
    safely(ptr::null_mut(), || {
        let status = registry::driver(id).and_then(|d| d.status());
        status.map_or(ptr::null_mut(), |s| give(&s))
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn ieum_voice_forget(id: i64) {
    registry::forget(id);
}

/// # Safety
/// `dir` is a C string; `why` is null or may be written to.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_voice_recover(
    dir: *const c_char,
    why: *mut *mut c_char,
) -> *mut c_char {
    // SAFETY: the caller's promise.
    match unsafe { text(dir) }.map_or(Err(DAMAGED), registry::recover) {
        Ok(json) => give(&json),
        Err(word) => {
            // SAFETY: the caller's promise.
            unsafe { tell(why, word) };
            ptr::null_mut()
        }
    }
}

/// # Safety
/// `dir` is a C string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_voice_in_use(dir: *const c_char) -> bool {
    // SAFETY: the caller's promise.
    unsafe { text(dir) }.is_some_and(registry::in_use)
}

#[unsafe(no_mangle)]
pub extern "C" fn ieum_voice_low_at_start() -> u64 {
    LOW_AT_START
}

#[unsafe(no_mangle)]
pub extern "C" fn ieum_voice_boot_ms() -> i64 {
    clock::system().boot_ms
}

// What follows is called by the app's own Rust (`src/sounds.rs` of the plugin).

/// [`door::prepare`]
///
/// # Safety
/// `folder` is a C string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_sounds_prepare(folder: *const c_char) -> *mut c_char {
    // SAFETY: the caller's promise.
    give(&door::prepare(unsafe { text(folder) }.unwrap_or("")))
}

/// [`door::progress`]
#[unsafe(no_mangle)]
pub extern "C" fn ieum_sounds_progress() -> *mut c_char {
    give(&door::progress())
}

/// [`door::stop`]
///
/// # Safety
/// `folder` is a C string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_sounds_stop(folder: *const c_char) {
    // SAFETY: the caller's promise.
    door::stop(unsafe { text(folder) }.unwrap_or(""));
}

/// Whether a recording runs, beside which no sound is opened.
#[unsafe(no_mangle)]
pub extern "C" fn ieum_sounds_recording() -> bool {
    safely(true, registry::recording)
}

/// [`door::play`]
///
/// # Safety
/// All three are C strings.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_sounds_play(
    data: *const c_char,
    what: *const c_char,
    to: *const c_char,
) -> *mut c_char {
    // SAFETY: the caller's promise.
    let read = |s| unsafe { text(s) }.unwrap_or("");
    give(&door::play(read(data), read(what), read(to)))
}

/// # Safety
/// `s` is null or came from a function here, and is not used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_voice_free(s: *mut c_char) {
    if !s.is_null() {
        // SAFETY: the caller's promise.
        drop(unsafe { CString::from_raw(s) });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(s: &str) -> CString {
        CString::new(s).unwrap()
    }

    fn take(s: *mut c_char) -> Option<String> {
        // SAFETY: only strings these functions gave out come here, once.
        unsafe {
            let text = text(s).map(str::to_owned);
            ieum_voice_free(s);
            text
        }
    }

    #[test]
    fn a_recording_through_the_c_door() {
        let _one = crate::sounds::tests::one();
        let dir = tempfile::tempdir().unwrap();
        let path = c(dir.path().to_str().unwrap());
        let mut why = ptr::null_mut();
        // SAFETY: every pointer here is to something that lives on.
        unsafe {
            assert_eq!(
                ieum_voice_start(path.as_ptr(), c("no").as_ptr(), &raw mut why),
                0
            );
            assert_eq!(take(why).as_deref(), Some("damaged"));
            let settings = c(r#"{"microphone":"phone"}"#);
            let id = ieum_voice_start(path.as_ptr(), settings.as_ptr(), &raw mut why);
            assert!(id > 0);
            assert_eq!(
                ieum_voice_start(path.as_ptr(), settings.as_ptr(), &raw mut why),
                0
            );
            assert_eq!(take(why).as_deref(), Some("in-use"));
            assert!(ieum_voice_in_use(path.as_ptr()));

            assert!(!ieum_voice_event(id, c(r#"{"type":"dance"}"#).as_ptr()));
            let mut lines = Vec::new();
            while !lines
                .iter()
                .any(|l: &String| l.contains(r#""type":"open""#))
            {
                lines.extend(take(ieum_voice_next(id, 5_000)));
            }
            let pcm = [900i16; 4_800];
            for _ in 0..20 {
                std::thread::sleep(Duration::from_millis(100));
                let at = ieum_voice_boot_ms();
                ieum_voice_sound(id, 1, pcm.as_ptr(), pcm.len(), 48_000, 1, at);
            }
            assert!(ieum_voice_event(
                id,
                c(r#"{"type":"finish","reason":"person"}"#).as_ptr()
            ));
            while let Some(line) = take(ieum_voice_next(id, 5_000)) {
                lines.push(line);
            }
            assert!(lines.last().unwrap().contains(r#""complete":true"#));
            assert!(
                take(ieum_voice_status(id))
                    .unwrap()
                    .contains(r#""durationMs":2000"#)
            );
            assert!(!ieum_voice_in_use(path.as_ptr()));
            ieum_voice_forget(id);
            assert!(!ieum_voice_event(id, c(r#"{"type":"pause"}"#).as_ptr()));
            let session = take(ieum_voice_recover(path.as_ptr(), &raw mut why)).unwrap();
            assert!(session.contains(r#""finishReason":"person""#));
        }
    }
}
