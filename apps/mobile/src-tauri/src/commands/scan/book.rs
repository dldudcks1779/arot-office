//! Book camera launch command bridging WebView requests to the native camera screen
//! and the persistent `ScanDraftStore` `incoming/` drop zone.

use crate::commands::scan::draft_store::ScanDraftStore;
use crate::commands::scan::{map_scan_error, run_blocking};
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use serde::Serialize;
use std::sync::Arc;
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_ieum_mobile::resolve_scan_bridge;
use tauri_plugin_ieum_mobile::scan::{
    BookCameraLaunchRequest, BookCameraSettings, NativeScanBridge,
};

/// Result returned to the renderer when the native book camera closes.
/// The caller can feed `draft_id` into `mobile_scan_draft_ingest_incoming` to
/// import any captured originals written into the draft's `incoming/` folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanBookCameraLaunchResult {
    pub draft_id: String,
    pub captured_count: u32,
    pub cancelled: bool,
}

pub fn launch_book_camera_impl(
    store: &ScanDraftStore,
    scan_bridge: &dyn NativeScanBridge,
    draft_id: Option<&str>,
    settings: Option<BookCameraSettings>,
) -> MobileResult<ScanBookCameraLaunchResult> {
    let settings = settings.unwrap_or_default();
    if settings.interval_sec == 0 {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.invalidInterval",
            "intervalSec must be at least 1 second",
        ));
    }

    // Reuse the draft store drop-zone reservation: validates an existing draft
    // or reserves a new draft ID without creating an empty folder on disk.
    let target = store.prepare_incoming(draft_id)?;

    let request = BookCameraLaunchRequest {
        draft_id: target.draft_id.clone(),
        incoming_dir: target.incoming_dir,
        settings,
    };

    let outcome = scan_bridge
        .launch_book_camera(&request)
        .map_err(map_scan_error)?;

    Ok(ScanBookCameraLaunchResult {
        draft_id: target.draft_id,
        captured_count: outcome.captured_count,
        cancelled: outcome.cancelled,
    })
}

#[tauri::command]
pub async fn mobile_scan_book_camera_launch<R: Runtime>(
    app: AppHandle<R>,
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: Option<String>,
    settings: Option<BookCameraSettings>,
) -> MobileResult<ScanBookCameraLaunchResult> {
    let scan_bridge = resolve_scan_bridge(&app);
    let store = store.inner().clone();
    run_blocking(move || {
        launch_book_camera_impl(
            store.as_ref(),
            scan_bridge.as_ref(),
            draft_id.as_deref(),
            settings,
        )
    })
    .await
}
