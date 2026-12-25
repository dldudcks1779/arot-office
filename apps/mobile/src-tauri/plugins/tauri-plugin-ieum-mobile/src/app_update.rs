//! What the store that installed the app says about a newer version. Android asks Google Play
//! (in-app updates, no network call of the app's own); iOS answers only the device's App Store
//! region, and the app crate asks Apple's public lookup itself.

use serde::{Deserialize, Serialize};

/// Google Play's answer. `Unknown` covers a build Play did not install (debug, sideloaded APK),
/// a device without Play, and any failed native call.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlayUpdateState {
    Available,
    None,
    #[default]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PlayUpdateStatus {
    pub state: PlayUpdateState,
    /// The version code Play offers, when one is available.
    pub build: Option<i64>,
}

impl PlayUpdateStatus {
    pub const UNKNOWN: Self = Self {
        state: PlayUpdateState::Unknown,
        build: None,
    };
}
