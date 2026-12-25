//! Multi-document folder search orchestrator (walking, bounded-concurrency Rust extraction,
//! native iOS PDFKit & Android WebView PDF worker coordination, streaming progress, pagination,
//! opaque document opening, and keyword presets).

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::search::extract_hwp::extract_hwp_or_hwpx;
use crate::search::extract_ooxml::{
    extract_docx_file, extract_epub_file, extract_pptx_file, extract_xlsx_file, extract_xmind_file,
};
use crate::search::extract_text::{
    STREAMING_TEXT_THRESHOLD_BYTES, extract_csv_file, extract_html_file, extract_text_file,
    stream_match_text_file,
};
use crate::search::extract_xls::extract_xls_file;
use crate::search::index::{IndexLookup, SearchIndex};
use crate::search::matcher::{CompiledQuery, match_blocks_cancellable};
use crate::search::types::{
    BlockLocator, DocSearchEvent, ExtractOutcome, ExtractedBlock, KeywordPreset, PdfExtractStatus,
    PendingPdfExtract, SEARCHABLE_EXTENSIONS, SearchDocResult, SearchIndexStats, SearchPageResponse,
    SearchPhase, SearchProgress, SearchScope, SearchSentenceHit, SkipReason, SkippedDoc,
    StartSearchRequest, StartSearchResponse, SubmitPdfPagesPayload,
};
use crate::storage::home::known_format;
use crate::storage::{MobileDocFormat, MobileDocSession, MobileFileService, persistent_doc_key};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};
use tauri_plugin_ieum_mobile::fs::{FolderGrantState, SEARCH_WORK_RELATIVE_DIR};
use uuid::Uuid;

const INITIAL_INLINE_HITS: usize = 50;
const PROGRESS_THROTTLE_MS: u64 = 120;
const RUST_WORKER_THREADS: usize = 2;
/// Keep at most 2 PDFs staged in cache awaiting the WebView worker (flow control, not a document limit).
const MAX_PENDING_PDFS: usize = 2;
const MAX_STORED_JOBS: usize = 4;
const PRESETS_FILE_NAME: &str = "search-presets.json";

/// RAII reservation of a PDF staging slot so concurrent workers cannot exceed `MAX_PENDING_PDFS`
/// via TOCTOU between checking the counter and copying the file. Disarmed once handed off to
/// `pending_pdfs`, where `submit_pdf_pages` releases the slot.
struct PdfSlotReservation<'a> {
    job: &'a JobRuntime,
    armed: bool,
}

impl<'a> PdfSlotReservation<'a> {
    fn acquire(job: &'a JobRuntime) -> Option<Self> {
        let mut c = job.state.lock().unwrap();
        while c.pending_pdf_count >= MAX_PENDING_PDFS && !job.cancelled.load(Ordering::Acquire) {
            c = job.pdf_slot_cv.wait(c).unwrap();
        }
        if job.cancelled.load(Ordering::Acquire) || c.finished_emitted {
            return None;
        }
        c.pending_pdf_count += 1;
        Some(Self { job, armed: true })
    }

    fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for PdfSlotReservation<'_> {
    fn drop(&mut self) {
        if self.armed {
            let mut c = self.job.state.lock().unwrap();
            c.pending_pdf_count = c.pending_pdf_count.saturating_sub(1);
            self.job.pdf_slot_cv.notify_all();
        }
    }
}

/// Event sink abstraction so `DocSearchService` can emit to Tauri or capture events in host tests.
pub type SearchEventSink = Arc<dyn Fn(DocSearchEvent) + Send + Sync>;

/// RAII guard that removes a staged temporary copy as soon as extraction finishes or cancels.
struct TempFileGuard {
    path: PathBuf,
}

impl TempFileGuard {
    fn new(path: PathBuf) -> Self {
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

#[derive(Debug, Clone)]
struct CandidateDoc {
    doc_id: String,
    doc_key: String,
    scope_id: String,
    uri: String,
    name: String,
    relative_path: String,
    folder_id: Option<String>,
    folder_name: Option<String>,
    format: MobileDocFormat,
    size_bytes: Option<u64>,
    modified_ms: Option<i64>,
    cloud_only: bool,
}

struct PendingPdfSlot {
    doc: CandidateDoc,
    staged_path: PathBuf,
}

struct JobRuntime {
    job_id: String,
    scope: SearchScope,
    query: CompiledQuery,
    started_at: Instant,
    cancelled: Arc<AtomicBool>,
    sink: SearchEventSink,
    docs_by_id: Mutex<HashMap<String, CandidateDoc>>,
    hits_by_doc: Mutex<HashMap<String, Vec<SearchSentenceHit>>>,
    pending_pdfs: Mutex<HashMap<String, PendingPdfSlot>>,
    state: Mutex<JobCounters>,
    pdf_slot_cv: Condvar,
    job_temp_dir: PathBuf,
}

struct JobCounters {
    phase: SearchPhase,
    total_files: usize,
    scanned_files: usize,
    matched_docs: usize,
    total_hits: usize,
    skipped_count: usize,
    current_file: Option<String>,
    rust_workers_done: bool,
    pending_pdf_count: usize,
    finished_emitted: bool,
    last_progress_emit: Instant,
}

impl JobRuntime {
    fn snapshot_progress(&self, counters: &JobCounters, error: Option<String>) -> SearchProgress {
        SearchProgress {
            job_id: self.job_id.clone(),
            phase: counters.phase,
            total_files: counters.total_files,
            scanned_files: counters.scanned_files,
            matched_docs: counters.matched_docs,
            total_hits: counters.total_hits,
            skipped_count: counters.skipped_count,
            current_file: counters.current_file.clone(),
            elapsed_ms: self.started_at.elapsed().as_millis() as u64,
            error_message: error,
        }
    }

    fn emit_progress_throttled(&self, force: bool) {
        if self.cancelled.load(Ordering::Acquire) {
            return;
        }
        let maybe_progress = {
            let mut c = self.state.lock().unwrap();
            if c.finished_emitted {
                return;
            }
            let now = Instant::now();
            if !force && now.duration_since(c.last_progress_emit) < Duration::from_millis(PROGRESS_THROTTLE_MS) {
                None
            } else {
                c.last_progress_emit = now;
                Some(self.snapshot_progress(&c, None))
            }
        };
        if let Some(progress) = maybe_progress {
            if !self.cancelled.load(Ordering::Acquire) {
                (self.sink)(DocSearchEvent::Progress { progress });
            }
        }
    }

    /// Attempts to finalize the job; returns `true` when this call emitted `Finished`.
    fn maybe_finish(&self) -> bool {
        let final_progress = {
            let mut c = self.state.lock().unwrap();
            if c.finished_emitted {
                return false;
            }
            let cancelled = self.cancelled.load(Ordering::Acquire);
            if !cancelled && (!c.rust_workers_done || c.pending_pdf_count > 0) {
                return false;
            }
            c.phase = if cancelled {
                SearchPhase::Cancelled
            } else {
                SearchPhase::Done
            };
            c.current_file = None;
            c.finished_emitted = true;
            self.snapshot_progress(&c, None)
        };
        self.pdf_slot_cv.notify_all();
        // Clean up any leftover staged PDFs for this job.
        self.cleanup_temp_dir();
        (self.sink)(DocSearchEvent::Finished {
            progress: final_progress,
        });
        true
    }

    fn cleanup_temp_dir(&self) {
        self.pending_pdfs.lock().unwrap().clear();
        let _ = fs::remove_dir_all(&self.job_temp_dir);
    }

    fn record_hits(&self, doc: &CandidateDoc, hits: Vec<SearchSentenceHit>) {
        if hits.is_empty() || self.cancelled.load(Ordering::Acquire) {
            return;
        }
        let hit_count = hits.len();
        let inline_hits: Vec<SearchSentenceHit> =
            hits.iter().take(INITIAL_INLINE_HITS).cloned().collect();
        {
            let mut c = self.state.lock().unwrap();
            if c.finished_emitted || self.cancelled.load(Ordering::Acquire) {
                return;
            }
            self.hits_by_doc
                .lock()
                .unwrap()
                .insert(doc.doc_id.clone(), hits);
            c.matched_docs += 1;
            c.total_hits += hit_count;
        }
        if self.cancelled.load(Ordering::Acquire) {
            return;
        }
        (self.sink)(DocSearchEvent::DocResult {
            job_id: self.job_id.clone(),
            doc: SearchDocResult {
                doc_id: doc.doc_id.clone(),
                name: doc.name.clone(),
                relative_path: doc.relative_path.clone(),
                folder_name: doc.folder_name.clone(),
                format: doc.format,
                size_bytes: doc.size_bytes,
                modified_at: doc.modified_ms,
                hit_count,
                hits: inline_hits,
            },
        });
    }

    fn record_skipped(&self, doc: &CandidateDoc, reason: SkipReason) {
        if self.cancelled.load(Ordering::Acquire) {
            return;
        }
        {
            let mut c = self.state.lock().unwrap();
            if c.finished_emitted || self.cancelled.load(Ordering::Acquire) {
                return;
            }
            c.skipped_count += 1;
        }
        if self.cancelled.load(Ordering::Acquire) {
            return;
        }
        let can_open = !matches!(reason, SkipReason::CloudOnly | SkipReason::Unsupported);
        (self.sink)(DocSearchEvent::Skipped {
            job_id: self.job_id.clone(),
            skipped: SkippedDoc {
                doc_id: doc.doc_id.clone(),
                name: doc.name.clone(),
                relative_path: doc.relative_path.clone(),
                folder_name: doc.folder_name.clone(),
                format: Some(doc.format),
                reason,
                can_open,
            },
        });
    }
}

pub struct DocSearchService {
    files: Arc<MobileFileService>,
    index: Arc<SearchIndex>,
    presets_path: PathBuf,
    jobs: Mutex<VecDeque<Arc<JobRuntime>>>,
}

impl DocSearchService {
    pub fn new(app_data_dir: PathBuf, files: Arc<MobileFileService>) -> Self {
        let index = Arc::new(SearchIndex::open(
            &app_data_dir,
            Some(files.bridge().as_ref()),
        ));
        let presets_path = app_data_dir.join(PRESETS_FILE_NAME);
        let svc = Self {
            files,
            index,
            presets_path,
            jobs: Mutex::new(VecDeque::new()),
        };
        svc.cleanup_orphan_temp_dir();
        svc.purge_revoked_folder_indices();
        svc
    }

    /// Purges cached index entries for any linked folder that was removed or whose OS grant was
    /// revoked/lost outside the app (e.g. Android dropped persisted URI permissions), so cached
    /// text is cleared immediately on startup rather than waiting for 30-day TTL eviction.
    pub fn purge_revoked_folder_indices(&self) {
        let indexed_ids = self.index.indexed_folder_ids();
        if indexed_ids.is_empty() {
            return;
        }
        let linked_by_id: HashMap<String, crate::storage::home::StoredFolder> = self
            .files
            .folder_store()
            .list()
            .unwrap_or_default()
            .into_iter()
            .map(|f| (f.id.clone(), f))
            .collect();
        for fid in indexed_ids {
            match linked_by_id.get(&fid) {
                None => {
                    self.index.purge_folder(&fid);
                }
                Some(folder) => {
                    let (grant, _) = self.files.check_and_refresh_folder_grant(folder);
                    if grant != FolderGrantState::Alive {
                        self.index.purge_folder(&fid);
                    }
                }
            }
        }
    }

    pub fn index(&self) -> Arc<SearchIndex> {
        self.index.clone()
    }

    fn search_temp_root(&self) -> PathBuf {
        self.files
            .bridge()
            .native_dirs()
            .map(|d| d.cache_dir.join(SEARCH_WORK_RELATIVE_DIR))
            .unwrap_or_else(|_| std::env::temp_dir().join("ieum-mobile-search-tmp"))
    }

    fn cleanup_orphan_temp_dir(&self) {
        let _ = fs::remove_dir_all(self.search_temp_root());
    }

    fn find_job(&self, job_id: &str) -> Option<Arc<JobRuntime>> {
        self.jobs
            .lock()
            .unwrap()
            .iter()
            .find(|j| j.job_id == job_id)
            .cloned()
    }

    pub fn start_search(
        self: &Arc<Self>,
        request: StartSearchRequest,
        sink: SearchEventSink,
    ) -> MobileResult<StartSearchResponse> {
        let Some(query) = CompiledQuery::compile(&request.terms, &request.options) else {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.search.emptyQuery",
                "search query cannot be empty",
            ));
        };

        let job_id = Uuid::new_v4().to_string();
        let job_temp_dir = self.search_temp_root().join(&job_id);
        let _ = fs::create_dir_all(&job_temp_dir);

        let now = Instant::now();
        let job = Arc::new(JobRuntime {
            job_id: job_id.clone(),
            scope: request.scope.clone(),
            query,
            started_at: now,
            cancelled: Arc::new(AtomicBool::new(false)),
            sink,
            docs_by_id: Mutex::new(HashMap::new()),
            hits_by_doc: Mutex::new(HashMap::new()),
            pending_pdfs: Mutex::new(HashMap::new()),
            state: Mutex::new(JobCounters {
                phase: SearchPhase::Walking,
                total_files: 0,
                scanned_files: 0,
                matched_docs: 0,
                total_hits: 0,
                skipped_count: 0,
                current_file: None,
                rust_workers_done: false,
                pending_pdf_count: 0,
                finished_emitted: false,
                last_progress_emit: now.checked_sub(Duration::from_secs(1)).unwrap_or(now),
            }),
            pdf_slot_cv: Condvar::new(),
            job_temp_dir,
        });

        {
            let mut jobs = self.jobs.lock().unwrap();
            // Cancel any previous still-running job so resources stay bounded.
            for prev in jobs.iter() {
                prev.cancelled.store(true, Ordering::Release);
                prev.pdf_slot_cv.notify_all();
            }
            jobs.push_back(job.clone());
            while jobs.len() > MAX_STORED_JOBS {
                if let Some(old) = jobs.pop_front() {
                    old.cancelled.store(true, Ordering::Release);
                    old.pdf_slot_cv.notify_all();
                    old.cleanup_temp_dir();
                }
            }
        }

        let service = self.clone();
        let scope = request.scope;
        let format_filter = request.options.formats;
        std::thread::Builder::new()
            .name(format!("ieum-search-{}", &job_id[..8]))
            .spawn(move || {
                service.run_search_job(job, scope, format_filter);
            })
            .map_err(|e| {
                MobileError::with_detail(
                    MobileErrorCode::InternalError,
                    "mobile.internalError",
                    e.to_string(),
                )
            })?;

        Ok(StartSearchResponse { job_id })
    }

    pub fn cancel_search(&self, job_id: &str) -> bool {
        let Some(job) = self.find_job(job_id) else {
            return false;
        };
        job.cancelled.store(true, Ordering::Release);
        job.pdf_slot_cv.notify_all();
        self.index.flush();
        job.maybe_finish();
        true
    }

    /// Cancels all active search jobs (used when a reloaded WebView re-attaches without having
    /// explicitly cancelled a prior search).
    pub fn cancel_all_searches(&self) -> usize {
        let jobs: Vec<Arc<JobRuntime>> = self.jobs.lock().unwrap().iter().cloned().collect();
        let mut count = 0usize;
        for job in jobs {
            if !job.cancelled.swap(true, Ordering::AcqRel) {
                count += 1;
            }
            job.pdf_slot_cv.notify_all();
            job.maybe_finish();
        }
        if count > 0 {
            self.index.flush();
        }
        count
    }

    /// Cancels any active search job that reads from `folder_id` (or all linked folders) before
    /// unlinking so workers stop before the folder grant and search index are removed.
    pub fn cancel_searches_for_folder(&self, folder_id: &str) {
        let targets: Vec<Arc<JobRuntime>> = {
            let jobs = self.jobs.lock().unwrap();
            jobs.iter()
                .filter(|j| match &j.scope {
                    SearchScope::Folder { folder_id: fid, .. } => fid == folder_id,
                    SearchScope::AllFolders => true,
                    SearchScope::DeviceDocs => false,
                })
                .cloned()
                .collect()
        };
        for job in targets {
            job.cancelled.store(true, Ordering::Release);
            job.pdf_slot_cv.notify_all();
            job.maybe_finish();
        }
    }

    fn scope_still_valid(&self, scope_id: &str) -> bool {
        if let Some(fid) = scope_id.strip_prefix("folder:") {
            return self
                .files
                .folder_store()
                .get(fid)
                .ok()
                .flatten()
                .is_some();
        }
        true
    }

    pub fn get_page(
        &self,
        job_id: &str,
        doc_id: &str,
        offset: usize,
        limit: usize,
    ) -> MobileResult<SearchPageResponse> {
        let job = self.find_job(job_id).ok_or_else(|| {
            MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.search.jobNotFound",
                "search job expired",
            )
        })?;
        let guard = job.hits_by_doc.lock().unwrap();
        let all = guard.get(doc_id).map(Vec::as_slice).unwrap_or(&[]);
        let total_hits = all.len();
        let end = offset.saturating_add(limit.max(1)).min(total_hits);
        let hits = if offset < total_hits {
            all[offset..end].to_vec()
        } else {
            Vec::new()
        };
        Ok(SearchPageResponse {
            job_id: job_id.to_string(),
            doc_id: doc_id.to_string(),
            total_hits,
            offset,
            hits,
        })
    }

    pub fn open_doc(&self, job_id: &str, doc_id: &str) -> MobileResult<MobileDocSession> {
        let job = self.find_job(job_id).ok_or_else(|| {
            MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.search.jobNotFound",
                "search job expired",
            )
        })?;
        let doc = job
            .docs_by_id
            .lock()
            .unwrap()
            .get(doc_id)
            .cloned()
            .ok_or_else(|| {
                MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.home.notFound",
                    "searched document not found",
                )
            })?;
        self.files
            .open_document_uri(&doc.uri, doc.folder_id.as_deref())
    }

    pub fn read_pending_pdf(&self, job_id: &str, doc_id: &str) -> MobileResult<Vec<u8>> {
        let path = self.pending_pdf_path(job_id, doc_id)?;
        fs::read(&path).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.fs.ioError",
                e.to_string(),
            )
        })
    }

    pub fn read_pending_pdf_range(
        &self,
        job_id: &str,
        doc_id: &str,
        offset: u64,
        length: usize,
    ) -> MobileResult<Vec<u8>> {
        let path = self.pending_pdf_path(job_id, doc_id)?;
        let mut file = File::open(&path).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.fs.ioError",
                e.to_string(),
            )
        })?;
        file.seek(SeekFrom::Start(offset)).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.fs.ioError",
                e.to_string(),
            )
        })?;
        let capped_len = length.min(16 * 1024 * 1024);
        let mut buf = vec![0u8; capped_len];
        let mut total = 0usize;
        while total < capped_len {
            let n = file.read(&mut buf[total..]).map_err(|e| {
                MobileError::with_detail(
                    MobileErrorCode::InternalError,
                    "mobile.fs.ioError",
                    e.to_string(),
                )
            })?;
            if n == 0 {
                break;
            }
            total += n;
        }
        buf.truncate(total);
        Ok(buf)
    }

    fn pending_pdf_path(&self, job_id: &str, doc_id: &str) -> MobileResult<PathBuf> {
        let job = self.find_job(job_id).ok_or_else(|| {
            MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.search.jobNotFound",
                "search job expired",
            )
        })?;
        let guard = job.pending_pdfs.lock().unwrap();
        guard
            .get(doc_id)
            .map(|slot| slot.staged_path.clone())
            .ok_or_else(|| {
                MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.home.notFound",
                    "pending PDF slot not found",
                )
            })
    }

    pub fn submit_pdf_pages(&self, payload: SubmitPdfPagesPayload) -> MobileResult<()> {
        let Some(job) = self.find_job(&payload.job_id) else {
            return Ok(());
        };
        let slot = job.pending_pdfs.lock().unwrap().remove(&payload.doc_id);
        let Some(slot) = slot else {
            return Ok(());
        };
        // Delete staged temporary PDF copy immediately after receiving extracted text.
        let _ = fs::remove_file(&slot.staged_path);

        if !job.cancelled.load(Ordering::Acquire) {
            match payload.status {
                PdfExtractStatus::Ok => {
                    let any_text_layer = payload
                        .pages
                        .iter()
                        .any(|p| p.has_text_layer && !p.text.trim().is_empty());
                    if !any_text_layer {
                        self.index.put_scanned_pdf_if(
                            &slot.doc.doc_key,
                            &slot.doc.scope_id,
                            slot.doc.size_bytes,
                            slot.doc.modified_ms,
                            || !job.cancelled.load(Ordering::Acquire) && self.scope_still_valid(&slot.doc.scope_id),
                        );
                        job.record_skipped(&slot.doc, SkipReason::ScannedPdf);
                    } else {
                        let blocks: Vec<ExtractedBlock> = payload
                            .pages
                            .into_iter()
                            .filter(|p| !p.text.trim().is_empty())
                            .map(|p| ExtractedBlock {
                                text: p.text,
                                locator: BlockLocator::Pdf { page: p.page },
                            })
                            .collect();
                        self.index.put_blocks_if(
                            &slot.doc.doc_key,
                            &slot.doc.scope_id,
                            slot.doc.size_bytes,
                            slot.doc.modified_ms,
                            &blocks,
                            || !job.cancelled.load(Ordering::Acquire) && self.scope_still_valid(&slot.doc.scope_id),
                        );
                        if let Ok(hits) =
                            match_blocks_cancellable(&slot.doc.doc_id, &blocks, &job.query, &job.cancelled)
                        {
                            job.record_hits(&slot.doc, hits);
                        }
                    }
                }
                PdfExtractStatus::Scanned => {
                    self.index.put_scanned_pdf_if(
                        &slot.doc.doc_key,
                        &slot.doc.scope_id,
                        slot.doc.size_bytes,
                        slot.doc.modified_ms,
                        || !job.cancelled.load(Ordering::Acquire) && self.scope_still_valid(&slot.doc.scope_id),
                    );
                    job.record_skipped(&slot.doc, SkipReason::ScannedPdf);
                }
                PdfExtractStatus::Encrypted => {
                    self.index.remove_doc(&slot.doc.doc_key);
                    job.record_skipped(&slot.doc, SkipReason::Encrypted);
                }
                PdfExtractStatus::Corrupt => {
                    job.record_skipped(&slot.doc, SkipReason::Corrupt);
                }
                PdfExtractStatus::ReadError => {
                    job.record_skipped(&slot.doc, SkipReason::ReadError);
                }
            }
        }

        let will_finish = {
            let mut c = job.state.lock().unwrap();
            c.scanned_files += 1;
            c.pending_pdf_count = c.pending_pdf_count.saturating_sub(1);
            c.rust_workers_done && c.pending_pdf_count == 0
        };
        job.pdf_slot_cv.notify_all();
        if will_finish || job.cancelled.load(Ordering::Acquire) {
            // Flush batched index manifest BEFORE emitting Finished so callers observe persisted state.
            self.index.flush();
        }
        job.emit_progress_throttled(false);
        job.maybe_finish();
        Ok(())
    }

    pub fn get_presets(&self) -> Vec<KeywordPreset> {
        let Ok(bytes) = fs::read(&self.presets_path) else {
            return Vec::new();
        };
        serde_json::from_slice::<Vec<KeywordPreset>>(&bytes).unwrap_or_default()
    }

    pub fn save_presets(&self, presets: Vec<KeywordPreset>) -> MobileResult<Vec<KeywordPreset>> {
        if let Some(parent) = self.presets_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let json = serde_json::to_vec_pretty(&presets).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.internalError",
                e.to_string(),
            )
        })?;
        let tmp = self.presets_path.with_extension("tmp");
        fs::write(&tmp, &json).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.fs.ioError",
                e.to_string(),
            )
        })?;
        fs::rename(&tmp, &self.presets_path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.fs.ioError",
                e.to_string(),
            )
        })?;
        Ok(presets)
    }

    pub fn index_stats(&self) -> SearchIndexStats {
        self.index.stats()
    }

    pub fn clear_index(&self) -> u64 {
        self.index.clear()
    }

    pub fn purge_folder_index(&self, folder_id: &str) {
        self.index.purge_folder(folder_id);
    }

    // ========================================================================
    // Search execution pipeline
    // ========================================================================

    fn run_search_job(
        self: Arc<Self>,
        job: Arc<JobRuntime>,
        scope: SearchScope,
        format_filter: Option<Vec<MobileDocFormat>>,
    ) {
        job.emit_progress_throttled(true);

        let allowed_formats: Option<Vec<MobileDocFormat>> = format_filter.filter(|v| !v.is_empty());

        let candidates = match self.collect_candidates(&scope, allowed_formats.as_deref(), &job.cancelled) {
            Ok(list) => list,
            Err(msg) => {
                let progress = {
                    let mut c = job.state.lock().unwrap();
                    c.phase = if job.cancelled.load(Ordering::Acquire) {
                        SearchPhase::Cancelled
                    } else {
                        SearchPhase::Error
                    };
                    c.finished_emitted = true;
                    job.snapshot_progress(&c, Some(msg))
                };
                job.cleanup_temp_dir();
                (job.sink)(DocSearchEvent::Finished { progress });
                return;
            }
        };

        if job.cancelled.load(Ordering::Acquire) {
            job.maybe_finish();
            return;
        }

        {
            let mut docs_map = job.docs_by_id.lock().unwrap();
            for doc in &candidates {
                docs_map.insert(doc.doc_id.clone(), doc.clone());
            }
            let mut c = job.state.lock().unwrap();
            c.phase = SearchPhase::Searching;
            c.total_files = candidates.len();
        }
        job.emit_progress_throttled(true);

        if candidates.is_empty() {
            {
                let mut c = job.state.lock().unwrap();
                c.rust_workers_done = true;
            }
            job.maybe_finish();
            return;
        }

        let queue = Arc::new(Mutex::new(VecDeque::from(candidates)));
        let worker_count = RUST_WORKER_THREADS.min(queue.lock().unwrap().len()).max(1);
        let mut handles = Vec::with_capacity(worker_count);

        for _ in 0..worker_count {
            let svc = self.clone();
            let job_ref = job.clone();
            let q = queue.clone();
            handles.push(std::thread::spawn(move || {
                loop {
                    if job_ref.cancelled.load(Ordering::Acquire) {
                        break;
                    }
                    let next = q.lock().unwrap().pop_front();
                    let Some(doc) = next else {
                        break;
                    };
                    let doc_for_panic = doc.clone();
                    let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        svc.process_candidate(&job_ref, doc);
                    }));
                    if res.is_err() {
                        job_ref.record_skipped(&doc_for_panic, SkipReason::Corrupt);
                        job_ref.state.lock().unwrap().scanned_files += 1;
                        job_ref.emit_progress_throttled(false);
                    }
                }
            }));
        }

        for h in handles {
            let _ = h.join();
        }

        {
            let mut c = job.state.lock().unwrap();
            c.rust_workers_done = true;
        }
        self.index.flush();
        job.emit_progress_throttled(true);
        if job.maybe_finish() {
            self.index.flush();
        }
    }

    fn collect_candidates(
        &self,
        scope: &SearchScope,
        allowed_formats: Option<&[MobileDocFormat]>,
        cancelled: &AtomicBool,
    ) -> Result<Vec<CandidateDoc>, String> {
        let exts: Vec<String> = SEARCHABLE_EXTENSIONS
            .iter()
            .map(|s| (*s).to_string())
            .collect();
        let mut out = Vec::new();
        let mut seen_keys = HashSet::new();

        match scope {
            SearchScope::Folder {
                folder_id,
                sub_path,
                ..
            } => {
                let folder = self
                    .files
                    .folder_store()
                    .get(folder_id)
                    .map_err(|e| e.detail.unwrap_or(e.message_key))?
                    .ok_or_else(|| "linked folder not found".to_string())?;
                let (state, active_uri) = self.files.check_and_refresh_folder_grant(&folder);
                if state != FolderGrantState::Alive {
                    return Err("folder grant lost".to_string());
                }
                let walked = self
                    .files
                    .bridge()
                    .walk_folder_tree(&active_uri, sub_path, &exts)
                    .map_err(|e| e.detail)?;
                for f in walked {
                    if cancelled.load(Ordering::Acquire) {
                        return Ok(Vec::new());
                    }
                    let Some(format) = known_format(&f.name) else {
                        continue;
                    };
                    if allowed_formats.is_some_and(|set| !set.contains(&format)) {
                        continue;
                    }
                    let doc_key = persistent_doc_key(&f.uri);
                    if !seen_keys.insert(doc_key.clone()) {
                        continue;
                    }
                    out.push(CandidateDoc {
                        doc_id: format!("d{}", out.len() + 1),
                        doc_key,
                        scope_id: format!("folder:{}", folder.id),
                        uri: f.uri,
                        name: f.name,
                        relative_path: f.relative_path,
                        folder_id: Some(folder.id.clone()),
                        folder_name: Some(folder.name.clone()),
                        format,
                        size_bytes: f.size_bytes,
                        modified_ms: f.modified_ms,
                        cloud_only: f.cloud_only,
                    });
                }
            }
            SearchScope::AllFolders => {
                let folders = self
                    .files
                    .folder_store()
                    .list()
                    .map_err(|e| e.detail.unwrap_or(e.message_key))?;
                for folder in folders {
                    if cancelled.load(Ordering::Acquire) {
                        return Ok(Vec::new());
                    }
                    let (state, active_uri) = self.files.check_and_refresh_folder_grant(&folder);
                    if state != FolderGrantState::Alive {
                        continue;
                    }
                    let Ok(walked) = self.files.bridge().walk_folder_tree(&active_uri, &[], &exts) else {
                        continue;
                    };
                    for f in walked {
                        let Some(format) = known_format(&f.name) else {
                            continue;
                        };
                        if allowed_formats.is_some_and(|set| !set.contains(&format)) {
                            continue;
                        }
                        let doc_key = persistent_doc_key(&f.uri);
                        if !seen_keys.insert(doc_key.clone()) {
                            continue;
                        }
                        out.push(CandidateDoc {
                            doc_id: format!("d{}", out.len() + 1),
                            doc_key,
                            scope_id: format!("folder:{}", folder.id),
                            uri: f.uri,
                            name: f.name,
                            relative_path: f.relative_path,
                            folder_id: Some(folder.id.clone()),
                            folder_name: Some(folder.name.clone()),
                            format,
                            size_bytes: f.size_bytes,
                            modified_ms: f.modified_ms,
                            cloud_only: f.cloud_only,
                        });
                    }
                }
            }
            SearchScope::DeviceDocs => {
                let docs = self
                    .files
                    .bridge()
                    .list_device_docs(&exts)
                    .map_err(|e| e.detail)?;
                for d in docs {
                    if cancelled.load(Ordering::Acquire) {
                        return Ok(Vec::new());
                    }
                    let Some(format) = known_format(&d.name) else {
                        continue;
                    };
                    if allowed_formats.is_some_and(|set| !set.contains(&format)) {
                        continue;
                    }
                    let doc_key = persistent_doc_key(&d.uri);
                    if !seen_keys.insert(doc_key.clone()) {
                        continue;
                    }
                    let rel = d
                        .relative_path
                        .unwrap_or_default()
                        .trim()
                        .trim_matches('/')
                        .to_string();
                    out.push(CandidateDoc {
                        doc_id: format!("d{}", out.len() + 1),
                        doc_key,
                        scope_id: "device".to_string(),
                        uri: d.uri,
                        name: d.name,
                        relative_path: rel,
                        folder_id: None,
                        folder_name: None,
                        format,
                        size_bytes: d.size_bytes,
                        modified_ms: d.modified_ms,
                        cloud_only: false,
                    });
                }
            }
        }

        // Prioritize recently modified documents first for faster perceived relevance.
        out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms).then_with(|| a.name.cmp(&b.name)));
        Ok(out)
    }

    fn process_candidate(&self, job: &Arc<JobRuntime>, doc: CandidateDoc) {
        if job.cancelled.load(Ordering::Acquire) {
            return;
        }
        {
            let mut c = job.state.lock().unwrap();
            c.current_file = Some(doc.name.clone());
        }
        job.emit_progress_throttled(false);

        if doc.cloud_only {
            job.record_skipped(&doc, SkipReason::CloudOnly);
            job.state.lock().unwrap().scanned_files += 1;
            job.emit_progress_throttled(false);
            return;
        }

        // 1. Check persistent on-demand index first (zero file copy if unchanged!).
        match self.index.get(&doc.doc_key, doc.size_bytes, doc.modified_ms) {
            IndexLookup::Blocks(blocks) => {
                let Ok(hits) =
                    match_blocks_cancellable(&doc.doc_id, &blocks, &job.query, &job.cancelled)
                else {
                    return;
                };
                job.record_hits(&doc, hits);
                job.state.lock().unwrap().scanned_files += 1;
                job.emit_progress_throttled(false);
                return;
            }
            IndexLookup::ScannedPdf => {
                job.record_skipped(&doc, SkipReason::ScannedPdf);
                job.state.lock().unwrap().scanned_files += 1;
                job.emit_progress_throttled(false);
                return;
            }
            IndexLookup::Miss => {}
        }

        // 2. Reserve a PDF staging slot atomically before copying so at most `MAX_PENDING_PDFS`
        //    PDFs ever reside in cache simultaneously (flow control, not a document limit).
        let mut pdf_slot = if doc.format == MobileDocFormat::Pdf {
            match PdfSlotReservation::acquire(job) {
                Some(slot) => Some(slot),
                None => return,
            }
        } else {
            None
        };

        // 3. Stage file from native URI into temporary search directory via streaming copy.
        let staged_path = job.job_temp_dir.join(format!("{}.tmp", doc.doc_id));
        if self
            .files
            .bridge()
            .copy_uri_to_file(&doc.uri, &staged_path)
            .is_err()
        {
            let _ = fs::remove_file(&staged_path);
            drop(pdf_slot);
            job.record_skipped(&doc, SkipReason::ReadError);
            job.state.lock().unwrap().scanned_files += 1;
            job.emit_progress_throttled(false);
            return;
        }

        if job.cancelled.load(Ordering::Acquire) {
            let _ = fs::remove_file(&staged_path);
            return;
        }

        // 4. Handle PDFs: iOS PDFKit native path vs Android WebView worker handoff.
        if doc.format == MobileDocFormat::Pdf {
            match self.files.bridge().extract_pdf_pages(&staged_path) {
                Ok(Some(native_res)) => {
                    let _guard = TempFileGuard::new(staged_path);
                    drop(pdf_slot);
                    if job.cancelled.load(Ordering::Acquire) {
                        return;
                    }
                    match native_res.status.as_str() {
                        "encrypted" => {
                            self.index.remove_doc(&doc.doc_key);
                            job.record_skipped(&doc, SkipReason::Encrypted);
                        }
                        "corrupt" => {
                            job.record_skipped(&doc, SkipReason::Corrupt);
                        }
                        "ok" => {
                            let blocks: Vec<ExtractedBlock> = native_res
                                .pages
                                .into_iter()
                                .filter(|p| !p.text.trim().is_empty())
                                .map(|p| ExtractedBlock {
                                    text: p.text,
                                    locator: BlockLocator::Pdf { page: p.page },
                                })
                                .collect();
                            if blocks.is_empty() {
                                self.index.put_scanned_pdf_if(
                                    &doc.doc_key,
                                    &doc.scope_id,
                                    doc.size_bytes,
                                    doc.modified_ms,
                                    || !job.cancelled.load(Ordering::Acquire) && self.scope_still_valid(&doc.scope_id),
                                );
                                job.record_skipped(&doc, SkipReason::ScannedPdf);
                            } else {
                                self.index.put_blocks_if(
                                    &doc.doc_key,
                                    &doc.scope_id,
                                    doc.size_bytes,
                                    doc.modified_ms,
                                    &blocks,
                                    || !job.cancelled.load(Ordering::Acquire) && self.scope_still_valid(&doc.scope_id),
                                );
                                if let Ok(hits) =
                                    match_blocks_cancellable(&doc.doc_id, &blocks, &job.query, &job.cancelled)
                                {
                                    job.record_hits(&doc, hits);
                                }
                            }
                        }
                        _ => {
                            job.record_skipped(&doc, SkipReason::ReadError);
                        }
                    }
                    job.state.lock().unwrap().scanned_files += 1;
                    job.emit_progress_throttled(false);
                }
                Ok(None) => {
                    // Android / WebView PDFium worker path: hold staged file until worker submits pages.
                    let size_bytes = doc
                        .size_bytes
                        .or_else(|| fs::metadata(&staged_path).ok().map(|m| m.len()));
                    let pending = PendingPdfExtract {
                        job_id: job.job_id.clone(),
                        doc_id: doc.doc_id.clone(),
                        name: doc.name.clone(),
                        size_bytes,
                    };
                    {
                        let c = job.state.lock().unwrap();
                        if c.finished_emitted || job.cancelled.load(Ordering::Acquire) {
                            drop(c);
                            let _ = fs::remove_file(&staged_path);
                            return;
                        }
                        job.pending_pdfs.lock().unwrap().insert(
                            doc.doc_id.clone(),
                            PendingPdfSlot { doc, staged_path },
                        );
                        if let Some(ref mut slot) = pdf_slot {
                            slot.disarm();
                        }
                    }
                    if job.cancelled.load(Ordering::Acquire) {
                        if let Some(slot) = job.pending_pdfs.lock().unwrap().remove(&pending.doc_id) {
                            let _ = fs::remove_file(&slot.staged_path);
                            let mut c = job.state.lock().unwrap();
                            c.pending_pdf_count = c.pending_pdf_count.saturating_sub(1);
                            job.pdf_slot_cv.notify_all();
                        }
                        return;
                    }
                    (job.sink)(DocSearchEvent::PdfNeeded {
                        job_id: job.job_id.clone(),
                        pdf: pending,
                    });
                }
                Err(_) => {
                    let _ = fs::remove_file(&staged_path);
                    drop(pdf_slot);
                    job.record_skipped(&doc, SkipReason::ReadError);
                    job.state.lock().unwrap().scanned_files += 1;
                    job.emit_progress_throttled(false);
                }
            }
            return;
        }

        // 5. All non-PDF formats: extract purely in Rust and immediately drop temp file via RAII.
        let guard = TempFileGuard::new(staged_path);
        let staged_size = doc
            .size_bytes
            .or_else(|| fs::metadata(guard.path()).ok().map(|m| m.len()))
            .unwrap_or(0);
        if matches!(doc.format, MobileDocFormat::Md | MobileDocFormat::Txt)
            && staged_size > STREAMING_TEXT_THRESHOLD_BYTES
        {
            let streamed = stream_match_text_file(
                guard.path(),
                &doc.doc_id,
                &job.query,
                &job.cancelled,
            );
            drop(guard);
            let Ok(streamed) = streamed else {
                return;
            };
            if job.cancelled.load(Ordering::Acquire) {
                return;
            }
            match streamed {
                Ok(hits) => job.record_hits(&doc, hits),
                Err(reason) => job.record_skipped(&doc, reason),
            }
            job.state.lock().unwrap().scanned_files += 1;
            job.emit_progress_throttled(false);
            return;
        }

        let outcome = extract_document_by_format(guard.path(), doc.format, &job.cancelled);
        drop(guard);

        let Ok(outcome) = outcome else {
            return;
        };
        if job.cancelled.load(Ordering::Acquire) {
            return;
        }

        match outcome {
            ExtractOutcome::Ok(blocks) => {
                self.index.put_blocks_if(
                    &doc.doc_key,
                    &doc.scope_id,
                    doc.size_bytes,
                    doc.modified_ms,
                    &blocks,
                    || !job.cancelled.load(Ordering::Acquire) && self.scope_still_valid(&doc.scope_id),
                );
                let Ok(hits) =
                    match_blocks_cancellable(&doc.doc_id, &blocks, &job.query, &job.cancelled)
                else {
                    return;
                };
                if job.cancelled.load(Ordering::Acquire) {
                    return;
                }
                job.record_hits(&doc, hits);
            }
            ExtractOutcome::Skipped(reason) => {
                if matches!(reason, SkipReason::Encrypted | SkipReason::Distribution) {
                    self.index.remove_doc(&doc.doc_key);
                }
                job.record_skipped(&doc, reason);
            }
        }

        job.state.lock().unwrap().scanned_files += 1;
        job.emit_progress_throttled(false);
    }
}

pub fn extract_document_by_format(
    path: &Path,
    format: MobileDocFormat,
    cancelled: &AtomicBool,
) -> Result<ExtractOutcome, ()> {
    match format {
        MobileDocFormat::Hwp => extract_hwp_or_hwpx(path, false, cancelled),
        MobileDocFormat::Hwpx => extract_hwp_or_hwpx(path, true, cancelled),
        MobileDocFormat::Docx => extract_docx_file(path, cancelled),
        MobileDocFormat::Xlsx | MobileDocFormat::Xlsm => extract_xlsx_file(path, cancelled),
        MobileDocFormat::Xls => extract_xls_file(path, cancelled),
        MobileDocFormat::Pptx => extract_pptx_file(path, cancelled),
        MobileDocFormat::Epub => extract_epub_file(path, cancelled),
        MobileDocFormat::Xmind => extract_xmind_file(path, cancelled),
        MobileDocFormat::Md | MobileDocFormat::Txt => extract_text_file(path, cancelled),
        MobileDocFormat::Csv => extract_csv_file(path, cancelled),
        MobileDocFormat::Html => extract_html_file(path, cancelled),
        MobileDocFormat::Pdf | MobileDocFormat::Voicenote => Ok(ExtractOutcome::Skipped(SkipReason::Unsupported)),
    }
}
