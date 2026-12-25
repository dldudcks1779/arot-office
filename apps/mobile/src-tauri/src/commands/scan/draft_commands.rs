//! Tauri command wrappers for persistent scan drafts (`mobile_scan_draft_*`).

use crate::commands::files::OkResult;
use crate::commands::scan::draft_store::{
    BatchPageOp, DraftAdoptSessionResult, DraftDeleteAllResult, DraftDetail, DraftIncomingTarget,
    DraftIngestResult, DraftMutationResult, DraftOcrCacheRead, DraftOcrCacheWrite, DraftOpenResult,
    DraftRecentNames, DraftRecognizeResult, DraftRenderedPage, DraftSourceBytes,
    DraftStagedJpegResult, DraftStorageUsage, DraftSummary, DraftThumbnail, PageSettingsPatch,
    ScanDraftStore,
};
use crate::commands::scan::{MobileScanState, run_blocking};
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use scan_engine::{Quality, SourceSettings};
use std::sync::Arc;
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_ieum_mobile::resolve_scan_bridge;
use tauri_plugin_ieum_mobile::scan::NativeOcrLine;

#[tauri::command]
pub async fn mobile_scan_draft_list(
    store: State<'_, Arc<ScanDraftStore>>,
) -> MobileResult<Vec<DraftSummary>> {
    let store = store.inner().clone();
    run_blocking(move || store.list()).await
}

#[tauri::command]
pub async fn mobile_scan_draft_adopt_session(
    store: State<'_, Arc<ScanDraftStore>>,
    session_nonce: String,
) -> MobileResult<DraftAdoptSessionResult> {
    let store = store.inner().clone();
    run_blocking(move || store.adopt_session(&session_nonce)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_open(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    owner_id: Option<String>,
    session_nonce: Option<String>,
) -> MobileResult<DraftOpenResult> {
    let store = store.inner().clone();
    run_blocking(move || store.open(&draft_id, owner_id.as_deref(), session_nonce.as_deref())).await
}

#[tauri::command]
pub async fn mobile_scan_draft_close(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    lock_token: Option<String>,
    session_nonce: Option<String>,
) -> MobileResult<OkResult> {
    let store = store.inner().clone();
    run_blocking(move || {
        store.close(&draft_id, lock_token.as_deref(), session_nonce.as_deref())?;
        Ok(OkResult { ok: true })
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_draft_create_temp(
    store: State<'_, Arc<ScanDraftStore>>,
    default_name: Option<String>,
    owner_id: Option<String>,
    session_nonce: Option<String>,
) -> MobileResult<DraftOpenResult> {
    let store = store.inner().clone();
    run_blocking(move || {
        store.create_temp(
            default_name.as_deref(),
            owner_id.as_deref(),
            session_nonce.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_draft_rename(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    name: String,
) -> MobileResult<DraftDetail> {
    let store = store.inner().clone();
    run_blocking(move || store.rename(&draft_id, &name)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_add_from_session(
    store: State<'_, Arc<ScanDraftStore>>,
    session_state: State<'_, Arc<MobileScanState>>,
    draft_id: Option<String>,
    session_id: String,
    page_ids: Vec<String>,
    default_name: Option<String>,
    hidden: Option<bool>,
) -> MobileResult<DraftMutationResult> {
    let store = store.inner().clone();
    let session_state = session_state.inner().clone();
    run_blocking(move || {
        store.add_from_session(
            session_state.as_ref(),
            draft_id.as_deref(),
            &session_id,
            &page_ids,
            default_name.as_deref(),
            hidden.unwrap_or(false),
        )
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_draft_add_photo(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: Option<String>,
    bytes_base64: String,
    default_name: Option<String>,
    hidden: Option<bool>,
    detect_quad: Option<bool>,
) -> MobileResult<DraftMutationResult> {
    let store = store.inner().clone();
    run_blocking(move || {
        let bytes = B64.decode(&bytes_base64).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.decode.base64",
                e.to_string(),
            )
        })?;
        store.add_photo(
            draft_id.as_deref(),
            &bytes,
            default_name.as_deref(),
            hidden.unwrap_or(false),
            detect_quad.unwrap_or(true),
        )
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_draft_prepare_incoming(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: Option<String>,
) -> MobileResult<DraftIncomingTarget> {
    let store = store.inner().clone();
    run_blocking(move || store.prepare_incoming(draft_id.as_deref())).await
}

#[tauri::command]
pub async fn mobile_scan_draft_ingest_incoming(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    default_name: Option<String>,
    hidden: Option<bool>,
) -> MobileResult<DraftIngestResult> {
    let store = store.inner().clone();
    run_blocking(move || {
        store.ingest_incoming(&draft_id, default_name.as_deref(), hidden.unwrap_or(false))
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_draft_update_source_settings(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    source_id: String,
    settings: SourceSettings,
) -> MobileResult<DraftDetail> {
    let store = store.inner().clone();
    run_blocking(move || store.update_source_settings(&draft_id, &source_id, settings)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_update_page_settings(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    page_id: String,
    patch: PageSettingsPatch,
) -> MobileResult<DraftDetail> {
    let store = store.inner().clone();
    run_blocking(move || store.update_page_settings(&draft_id, &page_id, patch)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_batch_update_pages(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    page_ids: Vec<String>,
    op: BatchPageOp,
) -> MobileResult<DraftDetail> {
    let store = store.inner().clone();
    run_blocking(move || store.batch_update_pages(&draft_id, &page_ids, op)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_reorder_pages(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    page_ids: Vec<String>,
) -> MobileResult<DraftDetail> {
    let store = store.inner().clone();
    run_blocking(move || store.reorder_pages(&draft_id, &page_ids)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_delete_pages(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    page_ids: Vec<String>,
) -> MobileResult<DraftDetail> {
    let store = store.inner().clone();
    run_blocking(move || store.delete_pages(&draft_id, &page_ids)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_render_page(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    page_id: String,
    quality: Option<Quality>,
) -> MobileResult<DraftRenderedPage> {
    let store = store.inner().clone();
    run_blocking(move || {
        store.render_page(&draft_id, &page_id, quality.unwrap_or(Quality::Original))
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_draft_stage_jpeg_output(
    store: State<'_, Arc<ScanDraftStore>>,
    session_state: State<'_, Arc<MobileScanState>>,
    draft_id: String,
    page_id: String,
    quality: Option<Quality>,
    session_id: Option<String>,
) -> MobileResult<DraftStagedJpegResult> {
    let store = store.inner().clone();
    let session_state = session_state.inner().clone();
    run_blocking(move || {
        store.stage_jpeg_output(
            session_state.as_ref(),
            &draft_id,
            &page_id,
            quality.unwrap_or(Quality::Original),
            session_id.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_draft_read_source(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    source_id: String,
) -> MobileResult<DraftSourceBytes> {
    let store = store.inner().clone();
    run_blocking(move || store.read_source(&draft_id, &source_id)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_thumbnail(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    page_id: String,
    max_long_side: Option<u32>,
) -> MobileResult<DraftThumbnail> {
    let store = store.inner().clone();
    run_blocking(move || store.thumbnail(&draft_id, &page_id, max_long_side)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_read_ocr(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    page_id: String,
) -> MobileResult<DraftOcrCacheRead> {
    let store = store.inner().clone();
    run_blocking(move || store.read_ocr(&draft_id, &page_id)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_write_ocr(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    page_id: String,
    lines: Vec<NativeOcrLine>,
) -> MobileResult<DraftOcrCacheWrite> {
    let store = store.inner().clone();
    run_blocking(move || store.write_ocr(&draft_id, &page_id, &lines)).await
}

#[tauri::command]
pub async fn mobile_scan_draft_recognize_page<R: Runtime>(
    app: AppHandle<R>,
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    page_id: String,
    preferred_langs: Option<Vec<String>>,
) -> MobileResult<DraftRecognizeResult> {
    let scan_bridge = resolve_scan_bridge(&app);
    let store = store.inner().clone();
    let langs = preferred_langs.unwrap_or_default();
    run_blocking(move || {
        store.recognize_page(&draft_id, &page_id, scan_bridge.as_ref(), &langs)
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_draft_mark_exported(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
    exported_name: Option<String>,
) -> MobileResult<DraftDetail> {
    let store = store.inner().clone();
    run_blocking(move || store.mark_exported(&draft_id, exported_name.as_deref())).await
}

#[tauri::command]
pub async fn mobile_scan_draft_recent_names(
    store: State<'_, Arc<ScanDraftStore>>,
) -> MobileResult<DraftRecentNames> {
    let store = store.inner().clone();
    run_blocking(move || Ok(DraftRecentNames { names: store.recent_names()? })).await
}

#[tauri::command]
pub async fn mobile_scan_draft_record_recent_name(
    store: State<'_, Arc<ScanDraftStore>>,
    name: String,
) -> MobileResult<DraftRecentNames> {
    let store = store.inner().clone();
    run_blocking(move || {
        Ok(DraftRecentNames {
            names: store.record_recent_name(&name)?,
        })
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_draft_delete(
    store: State<'_, Arc<ScanDraftStore>>,
    draft_id: String,
) -> MobileResult<OkResult> {
    let store = store.inner().clone();
    run_blocking(move || {
        store.delete(&draft_id)?;
        Ok(OkResult { ok: true })
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_draft_delete_all(
    store: State<'_, Arc<ScanDraftStore>>,
) -> MobileResult<DraftDeleteAllResult> {
    let store = store.inner().clone();
    run_blocking(move || store.delete_all()).await
}

#[tauri::command]
pub async fn mobile_scan_draft_storage_usage(
    store: State<'_, Arc<ScanDraftStore>>,
) -> MobileResult<DraftStorageUsage> {
    let store = store.inner().clone();
    run_blocking(move || store.storage_usage()).await
}
