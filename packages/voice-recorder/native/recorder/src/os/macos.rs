use std::ffi::{CStr, c_char, c_void};
use std::os::fd::RawFd;
use std::ptr::null;

use super::PowerStatus;

/// The one of the clocks that counts through sleep and is never set.
pub const CLOCK: libc::clockid_t = libc::CLOCK_MONOTONIC_RAW;

pub fn close_from(first: libc::c_uint) {
    // SAFETY: nothing in this program is open yet.
    unsafe {
        let most = libc::getdtablesize().min(4096);
        for fd in first as i32..most {
            libc::close(fd);
        }
    }
}

/// Keeps the loop off the slow cores and out of the timers that are put off.
pub fn raise_process() {
    // SAFETY: a plain call on this thread.
    unsafe {
        libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_USER_INTERACTIVE, 0);
    }
}

pub fn is_running(pid: u32) -> bool {
    // SAFETY: signal 0 only asks.
    let there = unsafe { libc::kill(pid as libc::pid_t, 0) } == 0
        || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM);
    there && !is_zombie(pid)
}

/// One that ended and that nobody has asked about yet still answers.
fn is_zombie(pid: u32) -> bool {
    // SAFETY: the call writes at most the size it is told.
    unsafe {
        let mut info: libc::proc_bsdinfo = std::mem::zeroed();
        let size = size_of_val(&info) as libc::c_int;
        let n = libc::proc_pidinfo(
            pid as libc::c_int,
            libc::PROC_PIDTBSDINFO,
            0,
            (&raw mut info).cast(),
            size,
        );
        // A zombie has nothing left to tell.
        n != size || info.pbi_status == libc::SZOMB
    }
}

/// The user and the process at the other end of a socket.
pub fn peer(fd: RawFd) -> (Option<libc::uid_t>, Option<u32>) {
    let (mut user, mut group) = (0, 0);
    let mut pid: libc::pid_t = 0;
    let mut size = size_of_val(&pid) as libc::socklen_t;
    // SAFETY: each call writes into what it is given.
    unsafe {
        let user = (libc::getpeereid(fd, &mut user, &mut group) == 0).then_some(user);
        let known = libc::getsockopt(
            fd,
            libc::SOL_LOCAL,
            libc::LOCAL_PEERPID,
            (&raw mut pid).cast(),
            &mut size,
        ) == 0;
        (user, u32::try_from(pid).ok().filter(|_| known))
    }
}

type CFString = *const c_void;

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFStringCreateWithCString(allocator: *const c_void, s: *const c_char, code: u32)
    -> CFString;
    fn CFEqual(a: *const c_void, b: *const c_void) -> u8;
    fn CFRelease(what: *const c_void);
}

#[link(name = "IOKit", kind = "framework")]
unsafe extern "C" {
    fn IOPMAssertionCreateWithName(kind: CFString, level: u32, name: CFString, id: *mut u32)
    -> i32;
    fn IOPMAssertionRelease(id: u32) -> i32;
    fn IOPSCopyPowerSourcesInfo() -> *const c_void;
    fn IOPSGetProvidingPowerSourceType(info: *const c_void) -> CFString;
}

const UTF8: u32 = 0x0800_0100;
const LEVEL_ON: u32 = 255;

struct Text(CFString);

impl Text {
    fn new(s: &CStr) -> Self {
        // SAFETY: the text ends with a zero.
        Text(unsafe { CFStringCreateWithCString(null(), s.as_ptr(), UTF8) })
    }
}

impl Drop for Text {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: made by us and released once.
            unsafe { CFRelease(self.0) };
        }
    }
}

/// Keeps the computer awake while it is told to. Its screen may go dark.
pub struct Power {
    held: Option<u32>,
}

impl Power {
    pub fn new() -> Self {
        Power { held: None }
    }

    pub fn keep(&mut self, awake: bool) -> PowerStatus {
        if !awake {
            self.let_go();
        } else if self.held.is_none() {
            let kind = Text::new(c"PreventUserIdleSystemSleep");
            let name = Text::new(c"Recording sound");
            let mut id = 0;
            // SAFETY: both texts live through the call, which writes one number.
            if unsafe { IOPMAssertionCreateWithName(kind.0, LEVEL_ON, name.0, &mut id) } == 0 {
                self.held = Some(id);
            }
        }
        PowerStatus {
            awake: self.held.is_some(),
            battery: on_battery(),
            screen_kept_on: false,
        }
    }

    fn let_go(&mut self) {
        if let Some(id) = self.held.take() {
            // SAFETY: made by us and released once.
            unsafe { IOPMAssertionRelease(id) };
        }
    }
}

impl Drop for Power {
    fn drop(&mut self) {
        self.let_go();
    }
}

fn on_battery() -> bool {
    let battery = Text::new(c"Battery Power");
    // SAFETY: the kind belongs to `info`, which is released after it was used.
    unsafe {
        let info = IOPSCopyPowerSourcesInfo();
        if info.is_null() {
            return false;
        }
        let kind = IOPSGetProvidingPowerSourceType(info);
        let on = !kind.is_null() && !battery.0.is_null() && CFEqual(kind, battery.0) != 0;
        CFRelease(info);
        on
    }
}
