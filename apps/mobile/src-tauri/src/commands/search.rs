use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::search::{
    DOC_SEARCH_EVENT_NAME, DocSearchService, KeywordPreset, SearchIndexStats, SearchPageResponse,
    StartSearchRequest, StartSearchResponse, SubmitPdfPagesPayload,
};
use crate::storage::MobileDocSession;
use serde::Serialize;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchOkResponse {
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearSearchIndexResponse {
    pub freed_bytes: u64,
}

async fn run_blocking<T, F>(op: F) -> MobileResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> MobileResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(op)
        .await
        .map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.internalError",
                e.to_string(),
            )
        })?
}

#[tauri::command]
pub async fn mobile_doc_search_start(
    app: AppHandle,
    search: State<'_, Arc<DocSearchService>>,
    request: StartSearchRequest,
) -> MobileResult<StartSearchResponse> {
    let svc = search.inner().clone();
    let app_clone = app.clone();
    let sink = Arc::new(move |event| {
        let _ = app_clone.emit(DOC_SEARCH_EVENT_NAME, event);
    });
    svc.start_search(request, sink)
}

#[tauri::command]
pub async fn mobile_doc_search_cancel(
    search: State<'_, Arc<DocSearchService>>,
    job_id: Option<String>,
) -> MobileResult<SearchOkResponse> {
    let ok = match job_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(id) => search.cancel_search(id),
        None => search.cancel_all_searches() > 0,
    };
    Ok(SearchOkResponse { ok })
}

#[tauri::command]
pub async fn mobile_doc_search_page(
    search: State<'_, Arc<DocSearchService>>,
    job_id: String,
    doc_id: String,
    offset: usize,
    limit: usize,
) -> MobileResult<SearchPageResponse> {
    search.get_page(&job_id, &doc_id, offset, limit)
}

#[tauri::command]
pub async fn mobile_doc_search_open_doc(
    search: State<'_, Arc<DocSearchService>>,
    job_id: String,
    doc_id: String,
) -> MobileResult<MobileDocSession> {
    let svc = search.inner().clone();
    run_blocking(move || svc.open_doc(&job_id, &doc_id)).await
}

#[tauri::command]
pub async fn mobile_doc_search_read_pdf(
    search: State<'_, Arc<DocSearchService>>,
    job_id: String,
    doc_id: String,
) -> MobileResult<tauri::ipc::Response> {
    let svc = search.inner().clone();
    let bytes = run_blocking(move || svc.read_pending_pdf(&job_id, &doc_id)).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn mobile_doc_search_read_pdf_range(
    search: State<'_, Arc<DocSearchService>>,
    job_id: String,
    doc_id: String,
    offset: u64,
    length: usize,
) -> MobileResult<tauri::ipc::Response> {
    let svc = search.inner().clone();
    let bytes =
        run_blocking(move || svc.read_pending_pdf_range(&job_id, &doc_id, offset, length)).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn mobile_doc_search_submit_pdf_pages(
    search: State<'_, Arc<DocSearchService>>,
    payload: SubmitPdfPagesPayload,
) -> MobileResult<SearchOkResponse> {
    let svc = search.inner().clone();
    run_blocking(move || {
        svc.submit_pdf_pages(payload)?;
        Ok(SearchOkResponse { ok: true })
    })
    .await
}

#[tauri::command]
pub async fn mobile_doc_search_get_presets(
    search: State<'_, Arc<DocSearchService>>,
) -> MobileResult<Vec<KeywordPreset>> {
    let svc = search.inner().clone();
    run_blocking(move || Ok(svc.get_presets())).await
}

#[tauri::command]
pub async fn mobile_doc_search_save_presets(
    search: State<'_, Arc<DocSearchService>>,
    presets: Vec<KeywordPreset>,
) -> MobileResult<Vec<KeywordPreset>> {
    let svc = search.inner().clone();
    run_blocking(move || svc.save_presets(presets)).await
}

#[tauri::command]
pub async fn mobile_doc_search_index_stats(
    search: State<'_, Arc<DocSearchService>>,
) -> MobileResult<SearchIndexStats> {
    let svc = search.inner().clone();
    run_blocking(move || Ok(svc.index_stats())).await
}

#[tauri::command]
pub async fn mobile_doc_search_clear_index(
    search: State<'_, Arc<DocSearchService>>,
) -> MobileResult<ClearSearchIndexResponse> {
    let svc = search.inner().clone();
    run_blocking(move || {
        Ok(ClearSearchIndexResponse {
            freed_bytes: svc.clear_index(),
        })
    })
    .await
}
