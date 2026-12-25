//! The decoders of the system, called through its C functions: Android's
//! `libmediandk` and the iPhone's AudioToolbox. They decode AAC, which is left
//! to them; nothing else here asks the system for anything.
//!
//! On Android they may be called only in the process that opens sound files
//! (`:hearing`), because a bad file can end the process it is decoded in.

#[cfg(target_os = "android")]
mod android;
#[cfg(any(target_os = "ios", target_os = "macos"))]
mod apple;
#[cfg(any(target_os = "android", test))]
mod batch;

use std::sync::atomic::{AtomicBool, Ordering};

use crate::formats::aac::Make;

static ON_THIS_MAC: AtomicBool = AtomicBool::new(false);

/// For tests: a Mac has the decoder of the iPhone, and the app does not use it
/// there, because Chromium decodes on a computer. Nothing happens elsewhere.
#[doc(hidden)]
pub fn decode_on_this_mac() {
    ON_THIS_MAC.store(cfg!(target_os = "macos"), Ordering::Relaxed);
}

/// `None` where sounds in AAC are not opened.
#[must_use]
pub fn aac() -> Option<Make> {
    #[cfg(target_os = "android")]
    let make: Option<Make> = Some(std::sync::Arc::new(android::decoder));
    #[cfg(target_os = "ios")]
    let make: Option<Make> = Some(std::sync::Arc::new(apple::decoder));
    #[cfg(target_os = "macos")]
    let make: Option<Make> = ON_THIS_MAC
        .load(Ordering::Relaxed)
        .then(|| std::sync::Arc::new(apple::decoder) as Make);
    #[cfg(not(any(target_os = "android", target_os = "ios", target_os = "macos")))]
    let make: Option<Make> = None;
    make
}
