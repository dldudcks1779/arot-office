//! What Swift calls: `ios/Voice/Sources/CIeumVoice/include/ieum_hear.h` describes
//! each function. Strings given out are freed with [`ieum_hear_free`].

use std::ffi::{CStr, CString, c_char};
use std::ptr;
use std::time::Duration;

use crate::door;

/// # Safety
/// `s` is null or a C string that lives as long as the caller's call.
unsafe fn text<'a>(s: *const c_char) -> &'a str {
    if s.is_null() {
        return "";
    }
    // SAFETY: what this function asks of its caller.
    unsafe { CStr::from_ptr(s) }.to_str().unwrap_or("")
}

fn give(s: &str) -> *mut c_char {
    CString::new(s).map_or(ptr::null_mut(), CString::into_raw)
}

#[unsafe(no_mangle)]
pub extern "C" fn ieum_hear_can() -> bool {
    door::can_hear()
}

/// # Safety
/// `voice` is a C string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_hear_open(voice: *const c_char) {
    // SAFETY: the caller's promise.
    door::open(unsafe { text(voice) });
}

/// # Safety
/// `job` is a C string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_hear_add(job: *const c_char) -> *mut c_char {
    // SAFETY: the caller's promise.
    door::hear(unsafe { text(job) }).map_or(ptr::null_mut(), give)
}

/// # Safety
/// `session` and `why` are C strings.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_hear_stop(session: *const c_char, why: *const c_char) {
    // SAFETY: the caller's promise.
    let (session, why) = unsafe { (text(session), text(why)) };
    door::stop(session, why);
}

/// # Safety
/// `how` is a C string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_hear_rest(how: *const c_char) {
    // SAFETY: the caller's promise.
    door::rest(unsafe { text(how) });
}

#[unsafe(no_mangle)]
pub extern "C" fn ieum_hear_next(wait_ms: u64) -> *mut c_char {
    give(&door::next(Duration::from_millis(wait_ms)))
}

#[unsafe(no_mangle)]
pub extern "C" fn ieum_hear_now() -> *mut c_char {
    give(&door::now())
}

/// # Safety
/// `file` is a C string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_hear_accept(file: *const c_char, went_on: bool) -> i32 {
    // SAFETY: the caller's promise.
    door::accept(unsafe { text(file) }, went_on) as i32
}

#[unsafe(no_mangle)]
pub extern "C" fn ieum_hear_fetch_begins() {
    door::fetch_begins();
}

#[unsafe(no_mangle)]
pub extern "C" fn ieum_hear_remove_models() -> bool {
    door::remove_models()
}

/// # Safety
/// `s` is null or came from a function here, and is not used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_hear_free(s: *mut c_char) {
    if !s.is_null() {
        // SAFETY: the caller's promise.
        drop(unsafe { CString::from_raw(s) });
    }
}
