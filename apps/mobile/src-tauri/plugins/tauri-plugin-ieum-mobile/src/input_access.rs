//! Read-only answer about how the user drives the device. Each read asks the OS; nothing is
//! stored or sent anywhere but the app's own WebView.

use serde::{Deserialize, Serialize};

/// `None` is unknown: desktop, an OS version that cannot tell, or a failed native call.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InputAccess {
    /// A screen reader (TalkBack, VoiceOver) is on.
    pub screen_reader: Option<bool>,
    /// A physical external keyboard with letter keys is attached.
    pub hardware_keyboard: Option<bool>,
}

impl InputAccess {
    pub const UNKNOWN: Self = Self {
        screen_reader: None,
        hardware_keyboard: None,
    };
}
