//! "Is there a newer version?" asked of the store that installed the app.
//!
//! Android asks Google Play on the device (in-app updates; the app makes no network call). iOS asks
//! Apple's public App Store lookup (`itunes.apple.com/lookup`, one HTTPS GET with the bundle id and
//! the region, no identifier of the user or device) and compares the App Store version with this
//! build's version. Nothing here fails loudly: what cannot be told is `unknown`.

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Runtime};
use tauri_plugin_ieum_mobile::fs::NativeFileBridge;

const LOOKUP_URL: &str = "https://itunes.apple.com/lookup";
const STORE_URL_PREFIX: &str = "https://apps.apple.com/";
const LOOKUP_TIMEOUT_SECS: u64 = 15;
/// Where the app is sold first; asked when the device's own region has no listing.
const FALLBACK_REGION: &str = "KR";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AppUpdateState {
    Available,
    None,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateCheck {
    pub state: AppUpdateState,
    /// The store's version when the store tells it (iOS); Google Play gives only a build number.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// Google Play's offered version code.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub build: Option<i64>,
}

impl AppUpdateCheck {
    const UNKNOWN: Self = Self {
        state: AppUpdateState::Unknown,
        version: None,
        build: None,
    };
}

/// The App Store page found by the last iOS check, opened by `mobile_app_update_start`.
static STORE_PAGE: Mutex<Option<String>> = Mutex::new(None);

#[tauri::command]
pub async fn mobile_app_update_check<R: Runtime>(app: AppHandle<R>) -> AppUpdateCheck {
    let bridge = tauri_plugin_ieum_mobile::resolve_file_bridge(&app);
    if cfg!(target_os = "android") {
        return play_check(bridge).await;
    }
    if cfg!(target_os = "ios") {
        let version = app.package_info().version.to_string();
        let bundle_id = app.config().identifier.clone();
        return app_store_check(bridge, &bundle_id, &version).await;
    }
    AppUpdateCheck::UNKNOWN
}

#[tauri::command]
pub async fn mobile_app_update_start<R: Runtime>(app: AppHandle<R>) -> MobileResult<()> {
    let bridge = tauri_plugin_ieum_mobile::resolve_file_bridge(&app);
    if cfg!(target_os = "android") {
        return tauri::async_runtime::spawn_blocking(move || bridge.start_play_update())
            .await
            .map_err(|e| unavailable(e.to_string()))?
            .map_err(|e| unavailable(e.detail));
    }
    let page = STORE_PAGE.lock().unwrap().clone();
    match page {
        Some(url) => bridge
            .open_external_url(&url)
            .map_err(|e| unavailable(e.detail)),
        None => Err(unavailable("no App Store page found yet")),
    }
}

fn unavailable(detail: impl Into<String>) -> MobileError {
    MobileError::with_detail(
        MobileErrorCode::InternalError,
        "mobile.update.unavailable",
        detail.into(),
    )
}

async fn play_check(bridge: Arc<dyn NativeFileBridge>) -> AppUpdateCheck {
    use tauri_plugin_ieum_mobile::app_update::PlayUpdateState;
    let status = tauri::async_runtime::spawn_blocking(move || bridge.play_update_status())
        .await
        .unwrap_or_default();
    AppUpdateCheck {
        state: match status.state {
            PlayUpdateState::Available => AppUpdateState::Available,
            PlayUpdateState::None => AppUpdateState::None,
            PlayUpdateState::Unknown => AppUpdateState::Unknown,
        },
        version: None,
        build: status.build,
    }
}

async fn app_store_check(
    bridge: Arc<dyn NativeFileBridge>,
    bundle_id: &str,
    current: &str,
) -> AppUpdateCheck {
    let region = tauri::async_runtime::spawn_blocking(move || bridge.store_region())
        .await
        .ok()
        .flatten();
    let Ok(client) = crate::ai::http::build_safe_http_client(LOOKUP_TIMEOUT_SECS) else {
        return AppUpdateCheck::UNKNOWN;
    };
    for region in lookup_regions(region.as_deref()) {
        let Some(body) = lookup(&client, bundle_id, &region).await else {
            // a network failure: asking another region would fail the same way
            return AppUpdateCheck::UNKNOWN;
        };
        if let Some(listing) = parse_lookup(&body) {
            *STORE_PAGE.lock().unwrap() = Some(listing.page.clone());
            return compare(current, listing);
        }
    }
    AppUpdateCheck::UNKNOWN
}

/// The device's region first, then the region the app is sold in first.
fn lookup_regions(device: Option<&str>) -> Vec<String> {
    let mut regions = Vec::new();
    if let Some(region) =
        device.filter(|r| r.len() == 2 && r.chars().all(|c| c.is_ascii_alphabetic()))
    {
        regions.push(region.to_ascii_uppercase());
    }
    if !regions.iter().any(|r| r == FALLBACK_REGION) {
        regions.push(FALLBACK_REGION.to_string());
    }
    regions
}

async fn lookup(client: &reqwest::Client, bundle_id: &str, region: &str) -> Option<String> {
    let response = client
        .get(LOOKUP_URL)
        .query(&[("bundleId", bundle_id), ("country", region)])
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.text().await.ok()
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Listing {
    version: String,
    page: String,
}

/// The first result's version and App Store page, or `None` when the region has no listing.
fn parse_lookup(body: &str) -> Option<Listing> {
    let value: serde_json::Value = serde_json::from_str(body).ok()?;
    let first = value.get("results")?.as_array()?.first()?;
    let version = first.get("version")?.as_str()?.trim();
    let page = first.get("trackViewUrl")?.as_str()?.trim();
    if version.is_empty() || !page.starts_with(STORE_URL_PREFIX) {
        return None;
    }
    Some(Listing {
        version: version.to_string(),
        page: page.to_string(),
    })
}

fn compare(current: &str, listing: Listing) -> AppUpdateCheck {
    match is_newer(&listing.version, current) {
        Some(true) => AppUpdateCheck {
            state: AppUpdateState::Available,
            version: Some(listing.version),
            build: None,
        },
        Some(false) => AppUpdateCheck {
            state: AppUpdateState::None,
            version: Some(listing.version),
            build: None,
        },
        None => AppUpdateCheck::UNKNOWN,
    }
}

/// Whether dotted version `store` is above `current` (`1.0.10` > `1.0.9`, `1.1` = `1.1.0`).
/// `None` when either is not dotted numbers.
fn is_newer(store: &str, current: &str) -> Option<bool> {
    let parse = |v: &str| -> Option<Vec<u64>> {
        v.trim()
            .split('.')
            .map(|part| part.parse::<u64>().ok())
            .collect()
    };
    let mut a = parse(store)?;
    let mut b = parse(current)?;
    let len = a.len().max(b.len());
    a.resize(len, 0);
    b.resize(len, 0);
    Some(a > b)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_ieum_mobile::app_update::{PlayUpdateState, PlayUpdateStatus};
    use tauri_plugin_ieum_mobile::fs::HostFileBridge;

    #[test]
    fn compares_dotted_versions_by_number() {
        assert_eq!(is_newer("1.0.1", "1.0.0"), Some(true));
        assert_eq!(is_newer("1.0.10", "1.0.9"), Some(true));
        assert_eq!(is_newer("1.1", "1.1.0"), Some(false));
        assert_eq!(is_newer("1.0.0", "1.0.0"), Some(false));
        assert_eq!(is_newer("0.9.9", "1.0.0"), Some(false));
        assert_eq!(is_newer("1.0.0-beta", "1.0.0"), None);
    }

    #[test]
    fn reads_the_first_listing() {
        let body = r#"{"resultCount":1,"results":[{"version":"1.0.2","trackViewUrl":"https://apps.apple.com/kr/app/x/id123?uo=4"}]}"#;
        assert_eq!(
            parse_lookup(body),
            Some(Listing {
                version: "1.0.2".into(),
                page: "https://apps.apple.com/kr/app/x/id123?uo=4".into(),
            })
        );
    }

    #[test]
    fn no_listing_or_a_foreign_page_is_nothing() {
        assert_eq!(parse_lookup(r#"{"resultCount":0,"results":[]}"#), None);
        assert_eq!(
            parse_lookup(
                r#"{"results":[{"version":"1.0.2","trackViewUrl":"https://example.com/"}]}"#
            ),
            None
        );
        assert_eq!(parse_lookup("not json"), None);
    }

    #[test]
    fn a_newer_listing_is_available_with_its_version() {
        let listing = Listing {
            version: "1.0.1".into(),
            page: "https://apps.apple.com/kr/app/x/id1".into(),
        };
        assert_eq!(
            compare("1.0.0", listing.clone()),
            AppUpdateCheck {
                state: AppUpdateState::Available,
                version: Some("1.0.1".into()),
                build: None,
            }
        );
        assert_eq!(compare("1.0.1", listing).state, AppUpdateState::None);
    }

    #[test]
    fn asks_the_device_region_then_the_first_market() {
        assert_eq!(lookup_regions(Some("us")), vec!["US", "KR"]);
        assert_eq!(lookup_regions(Some("KR")), vec!["KR"]);
        assert_eq!(lookup_regions(None), vec!["KR"]);
        assert_eq!(lookup_regions(Some("419")), vec!["KR"]);
    }

    #[test]
    fn passes_google_plays_answer_through() {
        let bridge = Arc::new(HostFileBridge::new());
        assert_eq!(
            tauri::async_runtime::block_on(play_check(bridge.clone())).state,
            AppUpdateState::Unknown
        );
        bridge.set_play_update_status(PlayUpdateStatus {
            state: PlayUpdateState::Available,
            build: Some(1234),
        });
        assert_eq!(
            tauri::async_runtime::block_on(play_check(bridge)),
            AppUpdateCheck {
                state: AppUpdateState::Available,
                version: None,
                build: Some(1234),
            }
        );
    }
}
