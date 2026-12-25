//! The two clocks the core wants, read together.

use std::time::{SystemTime, UNIX_EPOCH};

use ieum_voice_core::clock::Now;

pub fn now() -> Now {
    #[cfg(feature = "test-input")]
    if let Some(rig) = crate::test_input::rig() {
        return rig.now();
    }
    Now {
        boot_ms: crate::os::boot_ms(),
        wall_ms: wall_ms(),
    }
}

pub fn wall_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}
