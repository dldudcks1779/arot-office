//! The clocks `ieum_voice_core::clock::Now` asks for.

use std::time::{SystemTime, UNIX_EPOCH};

use ieum_voice_core::clock::Now;

/// Where the driver gets the time from; a test brings its own.
pub type Clock = Box<dyn Fn() -> Now + Send>;

#[must_use]
pub fn system() -> Now {
    let since_1970 = SystemTime::now().duration_since(UNIX_EPOCH);
    Now {
        boot_ms: boot_ms(),
        wall_ms: since_1970.map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX)),
    }
}

/// Keeps counting while the phone sleeps. On Android it is the clock of
/// `SystemClock.elapsedRealtime()`, so that the stamps Kotlin puts on sound and
/// the times read here can be compared; Swift asks this function itself.
#[cfg(unix)]
fn boot_ms() -> i64 {
    // Apple's monotonic raw clock is `mach_continuous_time`.
    #[cfg(target_vendor = "apple")]
    const CLOCK: libc::clockid_t = libc::CLOCK_MONOTONIC_RAW;
    #[cfg(not(target_vendor = "apple"))]
    const CLOCK: libc::clockid_t = libc::CLOCK_BOOTTIME;
    let mut t = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    // SAFETY: `t` outlives the call, which only writes to it.
    unsafe { libc::clock_gettime(CLOCK, &raw mut t) };
    #[allow(clippy::useless_conversion)] // 32-bit phones have other widths.
    let (s, n) = (i64::from(t.tv_sec), i64::from(t.tv_nsec));
    s * 1000 + n / 1_000_000
}

/// Only for tests on a developer's computer.
#[cfg(not(unix))]
fn boot_ms() -> i64 {
    use std::sync::LazyLock;
    use std::time::Instant;
    static START: LazyLock<Instant> = LazyLock::new(Instant::now);
    i64::try_from(START.elapsed().as_millis()).unwrap_or(i64::MAX)
}
