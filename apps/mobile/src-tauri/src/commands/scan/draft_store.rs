//! Persistent on-device scan draft storage (`<app_data>/scan-drafts/`).
//!
//! Each draft lives under `<app_data>/scan-drafts/<draftId>/`:
//! - `draft.json`: schema version 1 metadata, immutable source descriptors, and ordered pages
//! - `sources/`: untouched original images captured by the OS scanner, book camera, or photo picker
//! - `incoming/`: drop-zone where the book camera writes one completed image per capture
//! - `cache/`: disposable rendered JPEGs and thumbnails keyed by `scan-engine` cache keys
//! - `ocr/`: cached OCR line results keyed by `scan_engine::cache_key`
//!
//! Hidden temporary drafts (`hidden: true`) are excluded from listings, deleted immediately on
//! close, and swept on app startup. All mutations use atomic write-then-rename.

use crate::commands::scan::{
    MAX_IMPORT_IMAGE_BYTES, MobileScanState, map_scan_error, sanitize_scan_file_name,
    validate_opaque_id,
};
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use scan_engine::{
    Look, ORIGINAL_REENCODE_JPEG_QUALITY, PageLayout, PagePart, PageSettings, Quad, Quality,
    RenderDiagnostics, Rotation90, SETTINGS_FORMAT_VERSION, ScanError, SourceKind, SourceSettings,
    SpreadOrder,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri_plugin_ieum_mobile::fs::NativeFileBridge;
use tauri_plugin_ieum_mobile::scan::{NativeOcrLine, NativeScanBridge};
use uuid::Uuid;

/// Current serialized schema version of `draft.json`.
pub const DRAFT_FORMAT_VERSION: u32 = 1;

/// Subfolder name under the app data directory holding all scan drafts.
pub const SCAN_DRAFTS_DIR_NAME: &str = "scan-drafts";

/// File name under the app data directory storing recent export names.
const RECENT_NAMES_FILE_NAME: &str = "scan-recent-names.json";

/// Maximum number of recent export names kept on device (spec section 6.5).
pub const MAX_RECENT_EXPORT_NAMES: usize = 5;

/// Default thumbnail max long edge in pixels.
pub const DEFAULT_THUMB_MAX_LONG_SIDE: u32 = 320;

const DRAFT_FILE_NAME: &str = "draft.json";
const DRAFT_CORRUPT_BACKUP_NAME: &str = "draft.json.corrupt";
const HIDDEN_MARKER_FILE: &str = ".hidden";
const SOURCES_SUBDIR: &str = "sources";
const INCOMING_SUBDIR: &str = "incoming";
const CACHE_SUBDIR: &str = "cache";
const OCR_SUBDIR: &str = "ocr";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DraftSourceOrigin {
    DocumentScanner,
    BookCamera,
    Photo,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PageFlag {
    DewarpFailed,
    SplitFailed,
    FingerOverText,
    PossibleDuplicate,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceDiagnostics {
    #[serde(default)]
    pub dewarp_failed: bool,
    #[serde(default)]
    pub split_failed: bool,
    #[serde(default)]
    pub finger_over_text: bool,
    #[serde(default)]
    pub possible_duplicate: bool,
    #[serde(default)]
    pub width: u32,
    #[serde(default)]
    pub height: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftSource {
    pub id: String,
    pub file: String,
    pub sha256: String,
    pub origin: DraftSourceOrigin,
    pub settings: SourceSettings,
    #[serde(default)]
    pub diagnostics: SourceDiagnostics,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftPage {
    pub id: String,
    pub source_id: String,
    pub part: PagePart,
    pub settings: PageSettings,
    #[serde(default)]
    pub flags: Vec<PageFlag>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PendingIncomingCleanup {
    file: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    sha256: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftFile {
    pub format_version: u32,
    pub name: String,
    pub created_at: u64,
    pub updated_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exported_at: Option<u64>,
    #[serde(default)]
    pub hidden: bool,
    #[serde(default)]
    pub sources: Vec<DraftSource>,
    #[serde(default)]
    pub pages: Vec<DraftPage>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pending_incoming_cleanup: Vec<PendingIncomingCleanup>,
}

/// Page entry returned to the renderer, enriched with runtime integrity and dimension info.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftPageView {
    pub id: String,
    pub source_id: String,
    pub part: PagePart,
    pub settings: PageSettings,
    pub flags: Vec<PageFlag>,
    pub damaged: bool,
    pub width: u32,
    pub height: u32,
}

/// Full draft payload returned by open and mutation commands.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftDetail {
    pub id: String,
    pub format_version: u32,
    pub name: String,
    pub created_at: u64,
    pub updated_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exported_at: Option<u64>,
    pub hidden: bool,
    pub sources: Vec<DraftSource>,
    pub pages: Vec<DraftPageView>,
    pub has_damaged_pages: bool,
    pub damaged_page_ids: Vec<String>,
    #[serde(default)]
    pub draft_deleted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftAdoptSessionResult {
    pub released_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftStagedJpegResult {
    pub session_id: String,
    pub page_id: String,
    pub size_bytes: u64,
    pub cache_key: String,
    pub diagnostics: RenderDiagnostics,
    pub flags: Vec<PageFlag>,
}

/// Summary row shown in the scan home screen's draft list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftSummary {
    pub id: String,
    pub format_version: u32,
    pub name: String,
    pub page_count: usize,
    pub created_at: u64,
    pub updated_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exported_at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_page_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumb_base64: Option<String>,
    pub is_open: bool,
    pub unsupported_version: bool,
    pub damaged: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftOpenResult {
    pub lock_token: String,
    pub draft: DraftDetail,
    pub ingested_from_incoming: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftMutationResult {
    pub draft: DraftDetail,
    pub added_source_ids: Vec<String>,
    pub added_page_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftIncomingTarget {
    pub draft_id: String,
    pub incoming_dir: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftIngestResult {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub draft: Option<DraftDetail>,
    pub ingested_sources: usize,
    pub discarded_incomplete: usize,
    pub added_page_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftRenderedPage {
    pub bytes_base64: String,
    pub cache_key: String,
    pub diagnostics: RenderDiagnostics,
    pub flags: Vec<PageFlag>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftSourceBytes {
    pub bytes_base64: String,
    pub mime: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftThumbnail {
    pub bytes_base64: String,
    pub width: u32,
    pub height: u32,
    pub diagnostics: RenderDiagnostics,
    pub flags: Vec<PageFlag>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftOcrCacheRead {
    pub cache_key: String,
    pub hit: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lines: Option<Vec<NativeOcrLine>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftOcrCacheWrite {
    pub cache_key: String,
    pub ok: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftRecognizeResult {
    pub cache_key: String,
    pub cached: bool,
    pub lines: Vec<NativeOcrLine>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftRecentNames {
    pub names: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftDeleteAllResult {
    pub deleted_count: usize,
    pub freed_bytes: u64,
    pub skipped_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftStorageUsage {
    pub draft_count: usize,
    pub total_bytes: u64,
}

fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSettingsPatch {
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub quad: Option<Option<Quad>>,
    #[serde(default)]
    pub fine_rotation: Option<f64>,
    #[serde(default)]
    pub rotation90: Option<Rotation90>,
    #[serde(default)]
    pub look: Option<Look>,
    #[serde(default)]
    pub reset: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum BatchPageOp {
    RotateCw90,
    RotateCcw90,
    SetLook { look: Look },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IncomingSidecarMeta {
    #[serde(default)]
    origin: Option<DraftSourceOrigin>,
    #[serde(default)]
    settings: Option<SourceSettings>,
    #[serde(default)]
    possible_duplicate: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredOcrFile {
    format_version: u32,
    key: String,
    lines: Vec<NativeOcrLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredRecentNames {
    format_version: u32,
    names: Vec<String>,
}

#[derive(Debug, Clone)]
struct OpenLock {
    token: String,
    owner_id: Option<String>,
    session_nonce: Option<String>,
}

/// Managed persistent scan draft store backed by `<app_data>/scan-drafts/`.
pub struct ScanDraftStore {
    app_data_dir: PathBuf,
    drafts_root: PathBuf,
    recent_names_path: PathBuf,
    draft_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    recent_names_lock: Mutex<()>,
    open_locks: Mutex<HashMap<String, OpenLock>>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn io_err(detail: impl ToString) -> MobileError {
    MobileError::with_detail(
        MobileErrorCode::InternalError,
        "mobile.scan.ioError",
        detail.to_string(),
    )
}

fn map_engine_error(err: ScanError) -> MobileError {
    match err {
        ScanError::TooLarge { width, height } => MobileError::with_detail(
            MobileErrorCode::FileTooLarge,
            "mobile.scan.imageTooLarge",
            format!("{width}x{height}"),
        ),
        ScanError::UnsupportedFormat(msg) => MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.unsupportedFormat",
            msg,
        ),
        ScanError::DamagedImage(msg) => MobileError::with_detail(
            MobileErrorCode::CorruptContainer,
            "mobile.scan.damagedImage",
            msg,
        ),
        ScanError::UnsupportedFormatVersion(v) => MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.draftUnsupportedVersion",
            format!("settings formatVersion {v}"),
        ),
        ScanError::InvalidSetting(msg) => MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.invalidSetting",
            msg,
        ),
        ScanError::SplitFailed => MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.splitFailed",
            "could not detect book spine to split spread",
        ),
        ScanError::EncodeFailed(msg) => {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.scan.failed", msg)
        }
    }
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn detect_image_ext_and_mime(bytes: &[u8]) -> (&'static str, &'static str) {
    if bytes.len() >= 8 && &bytes[..8] == b"\x89PNG\r\n\x1a\n" {
        ("png", "image/png")
    } else {
        ("jpg", "image/jpeg")
    }
}

fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> MobileResult<()> {
    let parent = path
        .parent()
        .ok_or_else(|| io_err("missing parent directory"))?;
    fs::create_dir_all(parent).map_err(io_err)?;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let tmp = parent.join(format!(".{name}.{}.tmp", Uuid::new_v4().simple()));
    let write_res = fs::File::create(&tmp).and_then(|mut f| {
        f.write_all(bytes)?;
        f.sync_all()
    });
    if let Err(e) = write_res {
        let _ = fs::remove_file(&tmp);
        return Err(io_err(e));
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(io_err(e));
    }
    Ok(())
}

fn dir_size(path: &Path) -> u64 {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return 0;
    };
    if meta.is_file() {
        return meta.len();
    }
    if !meta.is_dir() {
        return 0;
    }
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    entries.flatten().map(|e| dir_size(&e.path())).sum()
}

fn merge_page_flags_from_diagnostics(
    existing: &[PageFlag],
    source_diag: &SourceDiagnostics,
    diag: &RenderDiagnostics,
) -> Vec<PageFlag> {
    let mut flags = Vec::with_capacity(4);
    if diag.dewarp_failed {
        flags.push(PageFlag::DewarpFailed);
    }
    if diag.split_failed || source_diag.split_failed {
        flags.push(PageFlag::SplitFailed);
    }
    if diag.finger_over_text {
        flags.push(PageFlag::FingerOverText);
    }
    if diag.possible_duplicate
        || source_diag.possible_duplicate
        || existing.contains(&PageFlag::PossibleDuplicate)
    {
        flags.push(PageFlag::PossibleDuplicate);
    }
    flags
}

fn enrich_render_diagnostics(
    mut diag: RenderDiagnostics,
    source_diag: &SourceDiagnostics,
) -> RenderDiagnostics {
    diag.split_failed |= source_diag.split_failed;
    diag.possible_duplicate |= source_diag.possible_duplicate;
    diag
}

fn default_look_for_source(kind: SourceKind) -> Look {
    match kind {
        SourceKind::Book => Look::Clear,
        SourceKind::Document => Look::Original,
    }
}

fn rotate_cw_90(r: Rotation90) -> Rotation90 {
    match r {
        Rotation90::Deg0 => Rotation90::Deg90,
        Rotation90::Deg90 => Rotation90::Deg180,
        Rotation90::Deg180 => Rotation90::Deg270,
        Rotation90::Deg270 => Rotation90::Deg0,
    }
}

fn rotate_ccw_90(r: Rotation90) -> Rotation90 {
    match r {
        Rotation90::Deg0 => Rotation90::Deg270,
        Rotation90::Deg90 => Rotation90::Deg0,
        Rotation90::Deg180 => Rotation90::Deg90,
        Rotation90::Deg270 => Rotation90::Deg180,
    }
}

fn validate_source_settings(settings: &SourceSettings) -> MobileResult<()> {
    scan_engine::validate_source_settings(settings).map_err(map_engine_error)
}

fn validate_page_settings(settings: &PageSettings) -> MobileResult<()> {
    scan_engine::validate_page_settings(settings).map_err(map_engine_error)
}

fn inspect_image_header(bytes: &[u8]) -> MobileResult<(u32, u32)> {
    scan_engine::inspect_dimensions(bytes).map_err(map_engine_error)
}

/// Natural numeric-aware filename comparison (`shot-9999.jpg` < `shot-10000.jpg`).
fn natural_cmp(a: &str, b: &str) -> Ordering {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    let mut i = 0usize;
    let mut j = 0usize;

    while i < ab.len() && j < bb.len() {
        let ad = ab[i].is_ascii_digit();
        let bd = bb[j].is_ascii_digit();
        if ad && bd {
            let a_start = i;
            while i < ab.len() && ab[i].is_ascii_digit() {
                i += 1;
            }
            let b_start = j;
            while j < bb.len() && bb[j].is_ascii_digit() {
                j += 1;
            }
            let a_trim = trim_leading_zeros(&ab[a_start..i]);
            let b_trim = trim_leading_zeros(&bb[b_start..j]);
            match a_trim.len().cmp(&b_trim.len()).then_with(|| a_trim.cmp(b_trim)) {
                Ordering::Equal => continue,
                non_eq => return non_eq,
            }
        } else {
            match ab[i].cmp(&bb[j]) {
                Ordering::Equal => {
                    i += 1;
                    j += 1;
                }
                non_eq => return non_eq,
            }
        }
    }
    ab.len().cmp(&bb.len()).then_with(|| a.cmp(b))
}

fn trim_leading_zeros(digits: &[u8]) -> &[u8] {
    let first_nz = digits
        .iter()
        .position(|&b| b != b'0')
        .unwrap_or(digits.len());
    &digits[first_nz..]
}

/// Resolves `layout == Spread && split == None` by running `scan_engine::detect_spine`.
/// Stores the detected split line when found; otherwise falls back to `layout = Single`
/// and returns `true` (`split_failed`) so only one page is created with `PageFlag::SplitFailed`.
fn resolve_spread_settings(bytes: &[u8], settings: &mut SourceSettings) -> bool {
    if settings.layout == PageLayout::Spread && settings.split.is_none() {
        match scan_engine::detect_spine(bytes) {
            Ok(det) if det.found && det.split.is_some() => {
                settings.split = det.split;
                false
            }
            _ => {
                settings.layout = PageLayout::Single;
                settings.split = None;
                true
            }
        }
    } else {
        false
    }
}

fn is_valid_safe_filename(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
}

fn is_incomplete_incoming_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    name.starts_with('.')
        || lower.ends_with(".tmp")
        || lower.ends_with(".part")
        || lower.ends_with(".partial")
}

fn is_incoming_image_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".jpg") || lower.ends_with(".jpeg") || lower.ends_with(".png")
}

fn sidecar_meta_path_for(image_path: &Path) -> Option<PathBuf> {
    let stem = image_path.file_stem()?.to_str()?;
    Some(image_path.with_file_name(format!("{stem}.meta.json")))
}

fn default_draft_name(requested: Option<&str>) -> String {
    if let Some(raw) = requested
        && let Ok(clean) = sanitize_scan_file_name(raw)
    {
        return clean;
    }
    "Scan".to_string()
}

fn build_pages_for_source(
    source_id: &str,
    settings: &SourceSettings,
    quad: Option<Quad>,
    possible_duplicate: bool,
    split_failed: bool,
) -> Vec<DraftPage> {
    let look = default_look_for_source(settings.kind);
    let mut flags = Vec::with_capacity(2);
    if split_failed {
        flags.push(PageFlag::SplitFailed);
    }
    if possible_duplicate {
        flags.push(PageFlag::PossibleDuplicate);
    }
    let parts: Vec<PagePart> = match settings.layout {
        PageLayout::Single => vec![PagePart::Whole],
        PageLayout::Spread => match settings.order {
            SpreadOrder::LeftFirst => vec![PagePart::Left, PagePart::Right],
            SpreadOrder::RightFirst => vec![PagePart::Right, PagePart::Left],
        },
    };
    parts
        .into_iter()
        .map(|part| DraftPage {
            id: format!("p-{}", Uuid::new_v4().simple()),
            source_id: source_id.to_string(),
            part,
            settings: PageSettings {
                format_version: SETTINGS_FORMAT_VERSION,
                part,
                quad: if part == PagePart::Whole { quad } else { None },
                fine_rotation: 0.0,
                rotation90: Rotation90::Deg0,
                look,
            },
            flags: flags.clone(),
        })
        .collect()
}

enum LoadedDraft {
    Valid(DraftFile),
    UnsupportedVersion {
        version: u32,
        name: String,
        created_at: u64,
        updated_at: u64,
    },
    Corrupt,
}

impl ScanDraftStore {
    /// Initializes the draft store under `<app_data_dir>/scan-drafts/`, applies iOS backup
    /// exclusion on the root folder, sweeps leftover hidden temporary drafts, recovers
    /// orphaned completed `incoming/` shots from crashes, and sweeps empty 0-page drafts.
    pub fn new(app_data_dir: PathBuf, bridge: Option<&dyn NativeFileBridge>) -> Self {
        let drafts_root = app_data_dir.join(SCAN_DRAFTS_DIR_NAME);
        let recent_names_path = app_data_dir.join(RECENT_NAMES_FILE_NAME);
        if fs::create_dir_all(&drafts_root).is_ok()
            && let Some(file_bridge) = bridge
        {
            let _ = file_bridge.exclude_from_backup(&drafts_root);
        }
        let store = Self {
            app_data_dir,
            drafts_root,
            recent_names_path,
            draft_locks: Mutex::new(HashMap::new()),
            recent_names_lock: Mutex::new(()),
            open_locks: Mutex::new(HashMap::new()),
        };
        store.cleanup_hidden_drafts_on_startup();
        store.recover_orphaned_incoming_on_startup();
        store.cleanup_empty_drafts_on_startup();
        store
    }

    pub fn drafts_root(&self) -> &Path {
        &self.drafts_root
    }

    fn draft_lock(&self, draft_id: &str) -> Arc<Mutex<()>> {
        let mut map = self.draft_locks.lock().unwrap_or_else(|p| p.into_inner());
        map.entry(draft_id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    fn remove_draft_lock_entry(&self, draft_id: &str) {
        self.draft_locks
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(draft_id);
    }

    fn draft_dir(&self, draft_id: &str) -> MobileResult<PathBuf> {
        validate_opaque_id(draft_id, "draftId")?;
        Ok(self.drafts_root.join(draft_id))
    }

    fn cleanup_hidden_drafts_on_startup(&self) {
        let Ok(entries) = fs::read_dir(&self.drafts_root) else {
            return;
        };
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            if dir.join(HIDDEN_MARKER_FILE).exists() {
                let _ = fs::remove_dir_all(&dir);
                continue;
            }
            if let Ok(text) = fs::read_to_string(dir.join(DRAFT_FILE_NAME))
                && let Ok(val) = serde_json::from_str::<serde_json::Value>(&text)
                && val.get("hidden").and_then(|v| v.as_bool()) == Some(true)
            {
                let _ = fs::remove_dir_all(&dir);
            }
        }
    }

    /// Recovers completed `incoming/` shots and orphaned `sources/` files left behind without
    /// `draft.json` by a prior crash. Runs only at app startup when no camera capture can be in progress.
    fn recover_orphaned_incoming_on_startup(&self) {
        let Ok(entries) = fs::read_dir(&self.drafts_root) else {
            return;
        };
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() || dir.join(HIDDEN_MARKER_FILE).exists() {
                continue;
            }
            let Some(id) = dir.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if validate_opaque_id(id, "draftId").is_err() {
                continue;
            }
            if !dir.join(DRAFT_FILE_NAME).exists() {
                if dir.join(INCOMING_SUBDIR).is_dir() {
                    let _ = self.ingest_incoming_locked(id, None, false);
                }
                if !dir.join(DRAFT_FILE_NAME).exists()
                    && dir.join(SOURCES_SUBDIR).is_dir()
                    && let Some(salvaged) = self.salvage_corrupt_draft(&dir)
                {
                    let _ = self.write_draft_file(&dir, &salvaged);
                }
            }
        }
    }

    /// Sweeps valid 0-page drafts at app startup (never touches unknown-version or corrupt drafts).
    fn cleanup_empty_drafts_on_startup(&self) {
        let Ok(entries) = fs::read_dir(&self.drafts_root) else {
            return;
        };
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            if matches!(self.read_draft_file(&dir), Ok(LoadedDraft::Valid(d)) if d.pages.is_empty())
            {
                let _ = fs::remove_dir_all(&dir);
            }
        }
    }

    fn read_draft_file(&self, dir: &Path) -> MobileResult<LoadedDraft> {
        let path = dir.join(DRAFT_FILE_NAME);
        let text = match fs::read_to_string(&path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.scan.draftNotFound",
                    dir.file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or_default()
                        .to_string(),
                ));
            }
            Err(_) => return Ok(LoadedDraft::Corrupt),
        };
        let raw: serde_json::Value = match serde_json::from_str(&text) {
            Ok(v) => v,
            Err(_) => return Ok(LoadedDraft::Corrupt),
        };
        let Some(ver) = raw.get("formatVersion").and_then(|v| v.as_u64()) else {
            return Ok(LoadedDraft::Corrupt);
        };
        let ver_u32 = u32::try_from(ver).unwrap_or(u32::MAX);
        if ver_u32 != DRAFT_FORMAT_VERSION {
            let name = raw
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("Scan")
                .to_string();
            let created_at = raw.get("createdAt").and_then(|v| v.as_u64()).unwrap_or(0);
            let updated_at = raw
                .get("updatedAt")
                .and_then(|v| v.as_u64())
                .unwrap_or(created_at);
            return Ok(LoadedDraft::UnsupportedVersion {
                version: ver_u32,
                name,
                created_at,
                updated_at,
            });
        }
        match serde_json::from_value::<DraftFile>(raw) {
            Ok(mut file) => {
                for page in &mut file.pages {
                    page.settings.part = page.part;
                }
                Ok(LoadedDraft::Valid(file))
            }
            Err(_) => Ok(LoadedDraft::Corrupt),
        }
    }

    fn write_draft_file(&self, dir: &Path, draft: &DraftFile) -> MobileResult<()> {
        fs::create_dir_all(dir).map_err(io_err)?;
        if draft.hidden {
            let _ = fs::write(dir.join(HIDDEN_MARKER_FILE), b"1");
        }
        let json = serde_json::to_vec_pretty(draft).map_err(io_err)?;
        write_bytes_atomic(&dir.join(DRAFT_FILE_NAME), &json)
    }

    fn source_path(dir: &Path, file_name: &str) -> MobileResult<PathBuf> {
        if !is_valid_safe_filename(file_name) {
            return Err(MobileError::with_detail(
                MobileErrorCode::CorruptContainer,
                "mobile.scan.damagedImage",
                file_name.to_string(),
            ));
        }
        Ok(dir.join(SOURCES_SUBDIR).join(file_name))
    }

    /// Returns true if `incoming/` currently holds any in-progress temporary file written by
    /// an active book camera capture (`.tmp`, `.part`, `.partial`, or dot-prefixed temp files).
    fn has_active_incoming_temp(dir: &Path) -> bool {
        let incoming_dir = dir.join(INCOMING_SUBDIR);
        let Ok(entries) = fs::read_dir(&incoming_dir) else {
            return false;
        };
        entries.flatten().any(|entry| {
            entry.path().is_file()
                && entry
                    .file_name()
                    .to_str()
                    .is_some_and(is_incomplete_incoming_name)
        })
    }

    /// Fast metadata-only source health check (dimensions > 0, file exists, and size > 0) using
    /// persisted dimensions from `draft.json`; full pixel decode verification is deferred to render time.
    fn validate_source_health(dir: &Path, source: &DraftSource) -> Option<(u32, u32)> {
        if source.diagnostics.width == 0 || source.diagnostics.height == 0 {
            return None;
        }
        let path = Self::source_path(dir, &source.file).ok()?;
        let meta = fs::metadata(&path).ok()?;
        if !meta.is_file() || meta.len() == 0 {
            return None;
        }
        Some((source.diagnostics.width, source.diagnostics.height))
    }

    fn build_detail(&self, draft_id: &str, dir: &Path, draft: &DraftFile) -> DraftDetail {
        let mut health_cache: HashMap<&str, Option<(u32, u32)>> = HashMap::new();
        for src in &draft.sources {
            let dims = Self::validate_source_health(dir, src);
            health_cache.insert(src.id.as_str(), dims);
        }

        let mut damaged_page_ids = Vec::new();
        let mut pages = Vec::with_capacity(draft.pages.len());
        for page in &draft.pages {
            let dims = health_cache.get(page.source_id.as_str()).copied().flatten();
            let damaged = dims.is_none();
            if damaged {
                damaged_page_ids.push(page.id.clone());
            }
            let (width, height) = dims.unwrap_or((0, 0));
            pages.push(DraftPageView {
                id: page.id.clone(),
                source_id: page.source_id.clone(),
                part: page.part,
                settings: page.settings.clone(),
                flags: page.flags.clone(),
                damaged,
                width,
                height,
            });
        }
        let has_damaged_pages = !damaged_page_ids.is_empty();
        DraftDetail {
            id: draft_id.to_string(),
            format_version: draft.format_version,
            name: draft.name.clone(),
            created_at: draft.created_at,
            updated_at: draft.updated_at,
            exported_at: draft.exported_at,
            hidden: draft.hidden,
            sources: draft.sources.clone(),
            pages,
            has_damaged_pages,
            damaged_page_ids,
            draft_deleted: false,
        }
    }

    /// Attempts to salvage readable source files from a draft whose `draft.json` was corrupted
    /// or missing. Unreadable files in `sources/` are kept as damaged entries (`width = 0, height = 0`)
    /// so `has_damaged_pages` and `damaged_page_ids` always remain consistent with the page list.
    fn salvage_corrupt_draft(&self, dir: &Path) -> Option<DraftFile> {
        let sources_dir = dir.join(SOURCES_SUBDIR);
        let Ok(entries) = fs::read_dir(&sources_dir) else {
            return None;
        };
        let mut files: Vec<String> = entries
            .flatten()
            .filter(|e| e.path().is_file())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|name| is_valid_safe_filename(name) && !is_incomplete_incoming_name(name))
            .collect();
        files.sort_by(|a, b| natural_cmp(a, b));

        let now = now_ms();
        let mut sources = Vec::new();
        let mut pages = Vec::new();
        let mut readable_count = 0usize;
        for file_name in files {
            let path = sources_dir.join(&file_name);
            let source_id = format!("src-{}", Uuid::new_v4().simple());
            let settings = SourceSettings::default();
            match fs::read(&path).ok().and_then(|bytes| {
                let (width, height) = inspect_image_header(&bytes).ok()?;
                Some((sha256_hex(&bytes), width, height))
            }) {
                Some((sha256, width, height)) => {
                    readable_count += 1;
                    sources.push(DraftSource {
                        id: source_id.clone(),
                        file: file_name,
                        sha256,
                        origin: DraftSourceOrigin::Photo,
                        settings: settings.clone(),
                        diagnostics: SourceDiagnostics {
                            width,
                            height,
                            ..Default::default()
                        },
                    });
                    pages.extend(build_pages_for_source(
                        &source_id,
                        &settings,
                        None,
                        false,
                        false,
                    ));
                }
                None => {
                    sources.push(DraftSource {
                        id: source_id.clone(),
                        file: file_name,
                        sha256: String::new(),
                        origin: DraftSourceOrigin::Photo,
                        settings: settings.clone(),
                        diagnostics: SourceDiagnostics {
                            width: 0,
                            height: 0,
                            ..Default::default()
                        },
                    });
                    pages.extend(build_pages_for_source(
                        &source_id,
                        &settings,
                        None,
                        false,
                        false,
                    ));
                }
            }
        }

        if readable_count == 0 {
            return None;
        }
        Some(DraftFile {
            format_version: DRAFT_FORMAT_VERSION,
            name: "Scan".to_string(),
            created_at: now,
            updated_at: now,
            exported_at: None,
            hidden: false,
            sources,
            pages,
            pending_incoming_cleanup: Vec::new(),
        })
    }

    /// Removes `incoming/` files already committed to `draft.json` before a prior crash.
    fn flush_pending_incoming_cleanup(dir: &Path, draft: &mut DraftFile) -> bool {
        if draft.pending_incoming_cleanup.is_empty() {
            return false;
        }
        let incoming_dir = dir.join(INCOMING_SUBDIR);
        for item in draft.pending_incoming_cleanup.drain(..) {
            if !is_valid_safe_filename(&item.file) {
                continue;
            }
            let path = incoming_dir.join(&item.file);
            if !path.is_file() {
                continue;
            }
            let should_remove = match item.sha256.as_deref() {
                Some(expected_sha) => fs::read(&path)
                    .ok()
                    .is_some_and(|bytes| sha256_hex(&bytes) == expected_sha),
                None => true,
            };
            if should_remove {
                let _ = fs::remove_file(&path);
            }
        }
        true
    }

    /// Recovers valid image files present in `sources/` that are not referenced by `draft.json`
    /// (e.g. left behind if a prior capture/import crashed before writing `draft.json`).
    fn recover_orphaned_sources_locked(
        &self,
        dir: &Path,
        draft: &mut DraftFile,
    ) -> MobileResult<usize> {
        let sources_dir = dir.join(SOURCES_SUBDIR);
        let Ok(entries) = fs::read_dir(&sources_dir) else {
            return Ok(0);
        };
        let referenced: HashSet<String> = draft.sources.iter().map(|s| s.file.clone()).collect();
        let mut orphans: Vec<String> = entries
            .flatten()
            .filter(|e| e.path().is_file())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|name| {
                is_valid_safe_filename(name)
                    && !is_incomplete_incoming_name(name)
                    && !referenced.contains(name)
            })
            .collect();
        if orphans.is_empty() {
            return Ok(0);
        }
        orphans.sort_by(|a, b| natural_cmp(a, b));

        let mut recovered = 0usize;
        for file_name in orphans {
            let path = sources_dir.join(&file_name);
            let Ok(bytes) = fs::read(&path) else {
                continue;
            };
            if bytes.is_empty() || bytes.len() > MAX_IMPORT_IMAGE_BYTES {
                continue;
            }
            let Ok((width, height)) = inspect_image_header(&bytes) else {
                continue;
            };
            let source_id = format!("src-{}", Uuid::new_v4().simple());
            let settings = SourceSettings::default();
            let new_pages = build_pages_for_source(&source_id, &settings, None, false, false);
            draft.sources.push(DraftSource {
                id: source_id,
                file: file_name,
                sha256: sha256_hex(&bytes),
                origin: DraftSourceOrigin::Photo,
                settings,
                diagnostics: SourceDiagnostics {
                    width,
                    height,
                    ..Default::default()
                },
            });
            draft.pages.extend(new_pages);
            recovered += 1;
        }

        if recovered > 0 {
            draft.updated_at = now_ms();
            draft.exported_at = None;
            self.write_draft_file(dir, draft)?;
        }
        Ok(recovered)
    }

    fn prune_orphaned_ocr(&self, dir: &Path, draft: &DraftFile) {
        let ocr_dir = dir.join(OCR_SUBDIR);
        let Ok(entries) = fs::read_dir(&ocr_dir) else {
            return;
        };
        let source_map: HashMap<&str, &DraftSource> = draft
            .sources
            .iter()
            .map(|s| (s.id.as_str(), s))
            .collect();
        let valid_keys: HashSet<String> = draft
            .pages
            .iter()
            .filter_map(|p| {
                let src = source_map.get(p.source_id.as_str())?;
                Some(scan_engine::cache_key(&src.sha256, &src.settings, &p.settings))
            })
            .collect();

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            if path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with('.'))
            {
                continue;
            }
            let keep = path
                .file_stem()
                .and_then(|s| s.to_str())
                .is_some_and(|stem| valid_keys.contains(stem));
            if !keep {
                let _ = fs::remove_file(&path);
            }
        }
    }

    /// Removes rendered JPEG and thumbnail cache files that no longer match any current page's
    /// settings, skipping hidden in-flight `.tmp` atomic-write files.
    fn prune_orphaned_cache(&self, dir: &Path, draft: &DraftFile) {
        let cache_dir = dir.join(CACHE_SUBDIR);
        let Ok(entries) = fs::read_dir(&cache_dir) else {
            return;
        };
        let source_map: HashMap<&str, &DraftSource> = draft
            .sources
            .iter()
            .map(|s| (s.id.as_str(), s))
            .collect();

        let mut valid_ckeys: HashSet<String> = HashSet::new();
        let mut valid_rkeys: HashSet<String> = HashSet::new();
        for p in &draft.pages {
            let Some(src) = source_map.get(p.source_id.as_str()) else {
                continue;
            };
            valid_ckeys.insert(scan_engine::cache_key(
                &src.sha256,
                &src.settings,
                &p.settings,
            ));
            for q in [Quality::Original, Quality::Balanced, Quality::Compact] {
                valid_rkeys.insert(scan_engine::render_cache_key(
                    &src.sha256,
                    &src.settings,
                    &p.settings,
                    q,
                ));
            }
        }

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if name.starts_with('.') {
                continue;
            }
            let keep = if let Some(rest) = name.strip_prefix("thumb-") {
                let ckey = rest.split('-').next().unwrap_or("");
                valid_ckeys.contains(ckey)
            } else if let Some(rkey) = name.strip_suffix(".diag.json") {
                valid_rkeys.contains(rkey)
            } else if let Some(rkey) = name.strip_suffix(".jpg") {
                valid_rkeys.contains(rkey)
            } else {
                false
            };
            if !keep {
                let _ = fs::remove_file(&path);
            }
        }
    }

    fn ingest_incoming_locked(
        &self,
        draft_id: &str,
        default_name: Option<&str>,
        hidden: bool,
    ) -> MobileResult<DraftIngestResult> {
        let dir = self.draft_dir(draft_id)?;
        let incoming_dir = dir.join(INCOMING_SUBDIR);
        let has_existing_draft = dir.join(DRAFT_FILE_NAME).exists();

        let mut existing_draft = if has_existing_draft {
            let mut d = self.load_valid_or_err(&dir, draft_id)?;
            if Self::flush_pending_incoming_cleanup(&dir, &mut d) {
                self.write_draft_file(&dir, &d)?;
            }
            Some(d)
        } else {
            None
        };

        if !incoming_dir.is_dir() {
            if let Some(loaded) = existing_draft {
                return Ok(DraftIngestResult {
                    draft: Some(self.build_detail(draft_id, &dir, &loaded)),
                    ingested_sources: 0,
                    discarded_incomplete: 0,
                    added_page_ids: Vec::new(),
                });
            }
            if dir.exists() && !dir.join(SOURCES_SUBDIR).is_dir() {
                let _ = fs::remove_dir_all(&dir);
            }
            return Ok(DraftIngestResult {
                draft: None,
                ingested_sources: 0,
                discarded_incomplete: 0,
                added_page_ids: Vec::new(),
            });
        }

        let mut all_names: Vec<String> = fs::read_dir(&incoming_dir)
            .map_err(io_err)?
            .flatten()
            .filter(|e| e.path().is_file())
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        all_names.sort_by(|a, b| natural_cmp(a, b));

        let mut discarded_incomplete = 0usize;
        let mut image_files = Vec::new();
        let mut meta_files = HashSet::new();

        for name in all_names {
            let path = incoming_dir.join(&name);
            if is_incomplete_incoming_name(&name) {
                let _ = fs::remove_file(&path);
                discarded_incomplete += 1;
            } else if name.to_ascii_lowercase().ends_with(".meta.json") {
                meta_files.insert(name);
            } else if is_incoming_image_name(&name) {
                image_files.push(name);
            } else {
                let _ = fs::remove_file(&path);
                discarded_incomplete += 1;
            }
        }

        let mut validated_items = Vec::new();
        for name in image_files {
            let path = incoming_dir.join(&name);
            let sidecar_path = sidecar_meta_path_for(&path);
            let bytes = match fs::read(&path) {
                Ok(b) if !b.is_empty() && b.len() <= MAX_IMPORT_IMAGE_BYTES => b,
                _ => {
                    let _ = fs::remove_file(&path);
                    if let Some(mp) = &sidecar_path {
                        let _ = fs::remove_file(mp);
                    }
                    discarded_incomplete += 1;
                    continue;
                }
            };
            let dims = match inspect_image_header(&bytes) {
                Ok(d) => d,
                Err(_) => {
                    let _ = fs::remove_file(&path);
                    if let Some(mp) = &sidecar_path {
                        let _ = fs::remove_file(mp);
                    }
                    discarded_incomplete += 1;
                    continue;
                }
            };
            let meta: Option<IncomingSidecarMeta> = sidecar_path
                .as_ref()
                .and_then(|mp| fs::read_to_string(mp).ok())
                .and_then(|s| serde_json::from_str(&s).ok());
            validated_items.push((path, sidecar_path, bytes, dims, meta));
        }

        // Remove any orphaned .meta.json files that had no paired image.
        for meta_name in meta_files {
            let mp = incoming_dir.join(&meta_name);
            if mp.exists() && !validated_items.iter().any(|(_, sp, _, _, _)| sp.as_ref() == Some(&mp)) {
                let _ = fs::remove_file(&mp);
            }
        }

        if validated_items.is_empty() {
            if let Some(loaded) = existing_draft {
                return Ok(DraftIngestResult {
                    draft: Some(self.build_detail(draft_id, &dir, &loaded)),
                    ingested_sources: 0,
                    discarded_incomplete,
                    added_page_ids: Vec::new(),
                });
            }
            if !dir.join(SOURCES_SUBDIR).is_dir() {
                let _ = fs::remove_dir_all(&dir);
            }
            return Ok(DraftIngestResult {
                draft: None,
                ingested_sources: 0,
                discarded_incomplete,
                added_page_ids: Vec::new(),
            });
        }

        let now = now_ms();
        let mut draft = existing_draft.take().unwrap_or(DraftFile {
            format_version: DRAFT_FORMAT_VERSION,
            name: default_draft_name(default_name),
            created_at: now,
            updated_at: now,
            exported_at: None,
            hidden,
            sources: Vec::new(),
            pages: Vec::new(),
            pending_incoming_cleanup: Vec::new(),
        });

        let sources_dir = dir.join(SOURCES_SUBDIR);
        fs::create_dir_all(&sources_dir).map_err(io_err)?;

        // Index any unreferenced files already in `sources/` by SHA-256 so resuming after a crash
        // between copying to `sources/` and writing `draft.json` reuses them without duplicating.
        let referenced_files: HashSet<String> =
            draft.sources.iter().map(|s| s.file.clone()).collect();
        let mut orphan_by_sha: HashMap<String, Vec<String>> = HashMap::new();
        if let Ok(entries) = fs::read_dir(&sources_dir) {
            let mut orphan_names: Vec<String> = entries
                .flatten()
                .filter(|e| e.path().is_file())
                .filter_map(|e| e.file_name().into_string().ok())
                .filter(|name| {
                    is_valid_safe_filename(name)
                        && !is_incomplete_incoming_name(name)
                        && !referenced_files.contains(name)
                })
                .collect();
            orphan_names.sort_by(|a, b| natural_cmp(a, b));
            for name in orphan_names {
                if let Ok(b) = fs::read(sources_dir.join(&name)) {
                    orphan_by_sha
                        .entry(sha256_hex(&b))
                        .or_default()
                        .push(name);
                }
            }
        }

        let mut added_page_ids = Vec::new();
        let ingested_sources = validated_items.len();
        let mut pending_cleanup: Vec<PendingIncomingCleanup> = Vec::new();

        for (src_path, sidecar_path, bytes, (width, height), meta) in validated_items {
            let source_id = format!("src-{}", Uuid::new_v4().simple());
            let sha = sha256_hex(&bytes);
            let reused_file = orphan_by_sha
                .get_mut(&sha)
                .and_then(|list| if list.is_empty() { None } else { Some(list.remove(0)) });
            let file_name = if let Some(existing_name) = reused_file {
                existing_name
            } else {
                let (ext, _) = detect_image_ext_and_mime(&bytes);
                let name = format!("{source_id}.{ext}");
                write_bytes_atomic(&sources_dir.join(&name), &bytes)?;
                name
            };

            let origin = meta
                .as_ref()
                .and_then(|m| m.origin)
                .unwrap_or(DraftSourceOrigin::BookCamera);
            let mut settings = meta
                .as_ref()
                .and_then(|m| m.settings.clone())
                .filter(|s| validate_source_settings(s).is_ok())
                .unwrap_or_else(|| SourceSettings {
                    kind: if origin == DraftSourceOrigin::BookCamera {
                        SourceKind::Book
                    } else {
                        SourceKind::Document
                    },
                    ..Default::default()
                });
            let split_failed = resolve_spread_settings(&bytes, &mut settings);
            let possible_duplicate = meta.as_ref().is_some_and(|m| m.possible_duplicate);

            let new_pages = build_pages_for_source(
                &source_id,
                &settings,
                None,
                possible_duplicate,
                split_failed,
            );
            for p in &new_pages {
                added_page_ids.push(p.id.clone());
            }
            draft.sources.push(DraftSource {
                id: source_id,
                file: file_name,
                sha256: sha.clone(),
                origin,
                settings,
                diagnostics: SourceDiagnostics {
                    split_failed,
                    possible_duplicate,
                    width,
                    height,
                    ..Default::default()
                },
            });
            draft.pages.extend(new_pages);

            if let Some(name) = src_path.file_name().and_then(|n| n.to_str()) {
                pending_cleanup.push(PendingIncomingCleanup {
                    file: name.to_string(),
                    sha256: Some(sha),
                });
            }
            if let Some(mp) = sidecar_path
                && let Some(meta_name) = mp.file_name().and_then(|n| n.to_str())
            {
                pending_cleanup.push(PendingIncomingCleanup {
                    file: meta_name.to_string(),
                    sha256: None,
                });
            }
        }

        // Persist draft.json BEFORE removing incoming/ files so a crash at any point never
        // loses a captured shot, and record pending cleanup so resuming never duplicates it.
        draft.updated_at = now_ms();
        draft.exported_at = None;
        draft.pending_incoming_cleanup = pending_cleanup;
        self.write_draft_file(&dir, &draft)?;

        if Self::flush_pending_incoming_cleanup(&dir, &mut draft) {
            let _ = self.write_draft_file(&dir, &draft);
        }

        Ok(DraftIngestResult {
            draft: Some(self.build_detail(draft_id, &dir, &draft)),
            ingested_sources,
            discarded_incomplete,
            added_page_ids,
        })
    }

    fn load_valid_or_err(&self, dir: &Path, draft_id: &str) -> MobileResult<DraftFile> {
        match self.read_draft_file(dir)? {
            LoadedDraft::Valid(d) => Ok(d),
            LoadedDraft::UnsupportedVersion { version, .. } => Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.draftUnsupportedVersion",
                format!("formatVersion {version}"),
            )),
            LoadedDraft::Corrupt => Err(MobileError::with_detail(
                MobileErrorCode::CorruptContainer,
                "mobile.scan.draftCorrupt",
                draft_id.to_string(),
            )),
        }
    }

    fn sync_page_flags_if_current(
        &self,
        draft_id: &str,
        dir: &Path,
        page_id: &str,
        expected_cache_key: &str,
        diag: &RenderDiagnostics,
    ) -> MobileResult<Vec<PageFlag>> {
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let Ok(mut draft) = self.load_valid_or_err(dir, draft_id) else {
            return Ok(merge_page_flags_from_diagnostics(
                &[],
                &SourceDiagnostics::default(),
                diag,
            ));
        };
        let Some(page_idx) = draft.pages.iter().position(|p| p.id == page_id) else {
            return Ok(merge_page_flags_from_diagnostics(
                &[],
                &SourceDiagnostics::default(),
                diag,
            ));
        };
        let source_diag = draft
            .sources
            .iter()
            .find(|s| s.id == draft.pages[page_idx].source_id)
            .cloned();
        let Some(source) = source_diag else {
            return Ok(draft.pages[page_idx].flags.clone());
        };
        let current_key = scan_engine::cache_key(
            &source.sha256,
            &source.settings,
            &draft.pages[page_idx].settings,
        );
        if current_key != expected_cache_key {
            // Page settings changed while rendering in parallel; keep current flags untouched.
            return Ok(draft.pages[page_idx].flags.clone());
        }
        let next_flags = merge_page_flags_from_diagnostics(
            &draft.pages[page_idx].flags,
            &source.diagnostics,
            diag,
        );
        if draft.pages[page_idx].flags != next_flags {
            draft.pages[page_idx].flags = next_flags.clone();
            self.write_draft_file(dir, &draft)?;
        }
        Ok(next_flags)
    }

    fn compute_thumbnail_unlocked(
        dir: &Path,
        source: &DraftSource,
        page: &DraftPage,
        max_long_side: u32,
    ) -> MobileResult<(String, u32, u32, String, RenderDiagnostics)> {
        let clamped = max_long_side.clamp(32, 1024);
        let ckey = scan_engine::cache_key(&source.sha256, &source.settings, &page.settings);
        let cache_dir = dir.join(CACHE_SUBDIR);
        let thumb_path = cache_dir.join(format!("thumb-{ckey}-{clamped}.jpg"));
        let diag_path = cache_dir.join(format!("thumb-{ckey}-{clamped}.diag.json"));
        if let (Ok(cached), Ok(diag_str)) = (fs::read(&thumb_path), fs::read_to_string(&diag_path))
            && let Ok(diag) = serde_json::from_str::<RenderDiagnostics>(&diag_str)
            && let Ok((width, height)) = inspect_image_header(&cached)
        {
            let enriched = enrich_render_diagnostics(diag, &source.diagnostics);
            return Ok((B64.encode(cached), width, height, ckey, enriched));
        }
        let src_path = Self::source_path(dir, &source.file)?;
        let src_bytes = fs::read(&src_path).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::CorruptContainer,
                "mobile.scan.pageDamaged",
                e.to_string(),
            )
        })?;
        let out = scan_engine::thumbnail(&src_bytes, &source.settings, &page.settings, clamped)
            .map_err(map_engine_error)?;
        let enriched = enrich_render_diagnostics(out.diagnostics, &source.diagnostics);
        let _ = write_bytes_atomic(&thumb_path, &out.bytes);
        if let Ok(diag_json) = serde_json::to_vec(&enriched) {
            let _ = write_bytes_atomic(&diag_path, &diag_json);
        }
        Ok((
            B64.encode(&out.bytes),
            enriched.width,
            enriched.height,
            ckey,
            enriched,
        ))
    }

    fn first_page_thumb(dir: &Path, draft: &DraftFile) -> (Option<String>, Option<String>) {
        let Some(first) = draft.pages.first() else {
            return (None, None);
        };
        let first_id = first.id.clone();
        let Some(src) = draft.sources.iter().find(|s| s.id == first.source_id) else {
            return (Some(first_id), None);
        };
        let thumb = Self::compute_thumbnail_unlocked(dir, src, first, DEFAULT_THUMB_MAX_LONG_SIDE)
            .ok()
            .map(|(b64, _, _, _, _)| b64);
        (Some(first_id), thumb)
    }

    /// Lists all visible (non-hidden, non-empty) drafts, newest updated first.
    /// Does not touch active `incoming/` directories so ongoing camera captures and `.tmp` files
    /// are never disturbed.
    pub fn list(&self) -> MobileResult<Vec<DraftSummary>> {
        let Ok(entries) = fs::read_dir(&self.drafts_root) else {
            return Ok(Vec::new());
        };
        let mut dir_ids: Vec<String> = entries
            .flatten()
            .filter(|e| e.path().is_dir())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|id| validate_opaque_id(id, "draftId").is_ok())
            .collect();
        dir_ids.sort();

        let open_ids: HashSet<String> = self
            .open_locks
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .keys()
            .cloned()
            .collect();

        let mut summaries = Vec::new();
        for id in dir_ids {
            let dir = self.drafts_root.join(&id);
            if dir.join(HIDDEN_MARKER_FILE).exists() {
                continue;
            }
            if !dir.join(DRAFT_FILE_NAME).exists() {
                continue;
            }

            let loaded = {
                let draft_mutex = self.draft_lock(&id);
                let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
                self.read_draft_file(&dir)
            };

            let is_open = open_ids.contains(&id);
            match loaded {
                Ok(LoadedDraft::Valid(draft)) => {
                    if draft.hidden || draft.pages.is_empty() {
                        continue;
                    }
                    let (first_page_id, thumb_base64) = Self::first_page_thumb(&dir, &draft);
                    let source_health: HashMap<&str, bool> = draft
                        .sources
                        .iter()
                        .map(|s| (s.id.as_str(), Self::validate_source_health(&dir, s).is_some()))
                        .collect();
                    let damaged = draft
                        .pages
                        .iter()
                        .any(|p| !source_health.get(p.source_id.as_str()).copied().unwrap_or(false));
                    summaries.push(DraftSummary {
                        id,
                        format_version: draft.format_version,
                        name: draft.name,
                        page_count: draft.pages.len(),
                        created_at: draft.created_at,
                        updated_at: draft.updated_at,
                        exported_at: draft.exported_at,
                        first_page_id,
                        thumb_base64,
                        is_open,
                        unsupported_version: false,
                        damaged,
                    });
                }
                Ok(LoadedDraft::UnsupportedVersion {
                    version,
                    name,
                    created_at,
                    updated_at,
                }) => {
                    summaries.push(DraftSummary {
                        id,
                        format_version: version,
                        name,
                        page_count: 0,
                        created_at,
                        updated_at,
                        exported_at: None,
                        first_page_id: None,
                        thumb_base64: None,
                        is_open,
                        unsupported_version: true,
                        damaged: false,
                    });
                }
                Ok(LoadedDraft::Corrupt) => {
                    summaries.push(DraftSummary {
                        id,
                        format_version: 0,
                        name: "Scan".to_string(),
                        page_count: 0,
                        created_at: 0,
                        updated_at: 0,
                        exported_at: None,
                        first_page_id: None,
                        thumb_base64: None,
                        is_open,
                        unsupported_version: false,
                        damaged: true,
                    });
                }
                Err(_) => continue,
            }
        }

        summaries.sort_by(|a, b| {
            b.updated_at
                .cmp(&a.updated_at)
                .then_with(|| a.id.cmp(&b.id))
        });
        Ok(summaries)
    }

    /// Adopts a new renderer session nonce and drops all locks belonging to any other session
    /// (cleaning up any abandoned hidden temporary drafts whose locks were evicted).
    pub fn adopt_session(&self, session_nonce: &str) -> MobileResult<DraftAdoptSessionResult> {
        validate_opaque_id(session_nonce, "sessionNonce")?;
        let evicted_ids: Vec<String> = {
            let mut locks = self.open_locks.lock().unwrap_or_else(|p| p.into_inner());
            let stale: Vec<String> = locks
                .iter()
                .filter(|(_, l)| l.session_nonce.as_deref() != Some(session_nonce))
                .map(|(id, _)| id.clone())
                .collect();
            for id in &stale {
                locks.remove(id);
            }
            stale
        };
        let released_count = evicted_ids.len();
        for id in evicted_ids {
            let _ = self.discard_temp_draft(&id);
        }
        Ok(DraftAdoptSessionResult { released_count })
    }

    /// Opens a draft with an exclusive in-process lock, ingesting any completed `incoming/` shots.
    pub fn open(
        &self,
        draft_id: &str,
        owner_id: Option<&str>,
        session_nonce: Option<&str>,
    ) -> MobileResult<DraftOpenResult> {
        let dir = self.draft_dir(draft_id)?;
        if let Some(nonce) = session_nonce {
            validate_opaque_id(nonce, "sessionNonce")?;
        }
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());

        // Check existing lock before mutating anything on disk.
        let reused_token = {
            let locks = self.open_locks.lock().unwrap_or_else(|p| p.into_inner());
            if let Some(existing) = locks.get(draft_id) {
                if owner_id.is_some()
                    && existing.owner_id.as_deref() == owner_id
                    && existing.session_nonce.as_deref() == session_nonce
                {
                    Some(existing.token.clone())
                } else {
                    return Err(MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.scan.draftAlreadyOpen",
                        draft_id.to_string(),
                    ));
                }
            } else {
                None
            }
        };

        let mut ingested_from_incoming = 0usize;

        let mut draft = match self.read_draft_file(&dir) {
            Ok(LoadedDraft::Valid(d)) => {
                if dir.join(INCOMING_SUBDIR).is_dir() {
                    let ingested = self.ingest_incoming_locked(draft_id, None, d.hidden)?;
                    ingested_from_incoming = ingested.ingested_sources;
                    self.load_valid_or_err(&dir, draft_id)?
                } else {
                    d
                }
            }
            Ok(LoadedDraft::UnsupportedVersion { version, .. }) => {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.scan.draftUnsupportedVersion",
                    format!("formatVersion {version}"),
                ));
            }
            Ok(LoadedDraft::Corrupt) => {
                if let Some(salvaged) = self.salvage_corrupt_draft(&dir) {
                    let corrupt_src = dir.join(DRAFT_FILE_NAME);
                    let corrupt_backup = dir.join(DRAFT_CORRUPT_BACKUP_NAME);
                    let _ = fs::copy(&corrupt_src, &corrupt_backup);
                    self.write_draft_file(&dir, &salvaged)?;
                    salvaged
                } else {
                    return Err(MobileError::with_detail(
                        MobileErrorCode::CorruptContainer,
                        "mobile.scan.draftCorrupt",
                        draft_id.to_string(),
                    ));
                }
            }
            Err(e) => {
                // If draft.json was missing, recover completed shots from incoming/ and/or orphan sources/.
                let mut recovered_from_incoming = false;
                if dir.join(INCOMING_SUBDIR).is_dir() {
                    let ingested = self.ingest_incoming_locked(draft_id, None, false)?;
                    if ingested.ingested_sources > 0 {
                        ingested_from_incoming = ingested.ingested_sources;
                        recovered_from_incoming = true;
                    }
                }
                if recovered_from_incoming {
                    self.load_valid_or_err(&dir, draft_id)?
                } else if dir.join(SOURCES_SUBDIR).is_dir()
                    && let Some(salvaged) = self.salvage_corrupt_draft(&dir)
                {
                    self.write_draft_file(&dir, &salvaged)?;
                    salvaged
                } else {
                    return Err(e);
                }
            }
        };

        // Recover any valid source files present in `sources/` that are missing from `draft.json`.
        let _ = self.recover_orphaned_sources_locked(&dir, &mut draft)?;

        let detail = self.build_detail(draft_id, &dir, &draft);

        let token = reused_token.unwrap_or_else(|| Uuid::new_v4().to_string());
        self.open_locks.lock().unwrap_or_else(|p| p.into_inner()).insert(
            draft_id.to_string(),
            OpenLock {
                token: token.clone(),
                owner_id: owner_id.map(str::to_string),
                session_nonce: session_nonce.map(str::to_string),
            },
        );

        Ok(DraftOpenResult {
            lock_token: token,
            draft: detail,
            ingested_from_incoming,
        })
    }

    /// Releases the open lock only when `lock_token` (and `session_nonce` if bound) match the
    /// active lock holder. Hidden temporary drafts are deleted once closed.
    pub fn close(
        &self,
        draft_id: &str,
        lock_token: Option<&str>,
        session_nonce: Option<&str>,
    ) -> MobileResult<()> {
        let dir = self.draft_dir(draft_id)?;
        if let Some(nonce) = session_nonce {
            validate_opaque_id(nonce, "sessionNonce")?;
        }
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        {
            let mut locks = self.open_locks.lock().unwrap_or_else(|p| p.into_inner());
            if let Some(existing) = locks.get(draft_id) {
                let token_matches = lock_token == Some(existing.token.as_str());
                let session_matches = existing.session_nonce.as_deref() == session_nonce;
                if !token_matches || !session_matches {
                    return Err(MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.scan.invalidLockToken",
                        "matching lockToken is required to close an open draft",
                    ));
                }
                locks.remove(draft_id);
            }
        }
        let is_hidden = dir.join(HIDDEN_MARKER_FILE).exists()
            || matches!(self.read_draft_file(&dir), Ok(LoadedDraft::Valid(d)) if d.hidden);
        if is_hidden {
            let _ = fs::remove_dir_all(&dir);
            self.remove_draft_lock_entry(draft_id);
        }
        Ok(())
    }

    /// Internal cleanup path for an unlocked hidden temporary draft (used after session adoption
    /// or insert-flow abort when no lock is held).
    pub fn discard_temp_draft(&self, draft_id: &str) -> MobileResult<()> {
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        if self
            .open_locks
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .contains_key(draft_id)
        {
            return Ok(());
        }
        let is_hidden = dir.join(HIDDEN_MARKER_FILE).exists()
            || matches!(self.read_draft_file(&dir), Ok(LoadedDraft::Valid(d)) if d.hidden);
        if is_hidden {
            let _ = fs::remove_dir_all(&dir);
            self.remove_draft_lock_entry(draft_id);
        }
        Ok(())
    }

    /// Creates a hidden temporary draft (`hidden: true`) for ephemeral flows such as PDF insert.
    pub fn create_temp(
        &self,
        default_name: Option<&str>,
        owner_id: Option<&str>,
        session_nonce: Option<&str>,
    ) -> MobileResult<DraftOpenResult> {
        if let Some(nonce) = session_nonce {
            validate_opaque_id(nonce, "sessionNonce")?;
        }
        let id = Uuid::new_v4().to_string();
        let draft_mutex = self.draft_lock(&id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let dir = self.drafts_root.join(&id);
        let now = now_ms();
        let draft = DraftFile {
            format_version: DRAFT_FORMAT_VERSION,
            name: default_draft_name(default_name),
            created_at: now,
            updated_at: now,
            exported_at: None,
            hidden: true,
            sources: Vec::new(),
            pages: Vec::new(),
            pending_incoming_cleanup: Vec::new(),
        };
        self.write_draft_file(&dir, &draft)?;
        let token = Uuid::new_v4().to_string();
        self.open_locks.lock().unwrap_or_else(|p| p.into_inner()).insert(
            id.clone(),
            OpenLock {
                token: token.clone(),
                owner_id: owner_id.map(str::to_string),
                session_nonce: session_nonce.map(str::to_string),
            },
        );
        let detail = self.build_detail(&id, &dir, &draft);
        Ok(DraftOpenResult {
            lock_token: token,
            draft: detail,
            ingested_from_incoming: 0,
        })
    }

    /// Reserves a draft id and `incoming/` drop-zone path for the book camera without creating
    /// any directory on disk when `draft_id` is `None`.
    pub fn prepare_incoming(&self, draft_id: Option<&str>) -> MobileResult<DraftIncomingTarget> {
        let id = match draft_id {
            Some(existing) => {
                let dir = self.draft_dir(existing)?;
                if !dir.join(DRAFT_FILE_NAME).exists() {
                    return Err(MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.scan.draftNotFound",
                        existing.to_string(),
                    ));
                }
                existing.to_string()
            }
            None => Uuid::new_v4().to_string(),
        };
        let incoming_dir = self.drafts_root.join(&id).join(INCOMING_SUBDIR);
        Ok(DraftIncomingTarget {
            draft_id: id,
            incoming_dir,
        })
    }

    /// Moves all completed valid images from `incoming/` into `sources/` and discards incomplete
    /// temp files. Never creates a 0-page draft when no valid images were captured.
    pub fn ingest_incoming(
        &self,
        draft_id: &str,
        default_name: Option<&str>,
        hidden: bool,
    ) -> MobileResult<DraftIngestResult> {
        validate_opaque_id(draft_id, "draftId")?;
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        self.ingest_incoming_locked(draft_id, default_name, hidden)
    }

    /// Moves/copies scanned pages from a legacy OS-scanner temp session into a draft, creating
    /// the draft when `draft_id` is `None`.
    pub fn add_from_session(
        &self,
        session_state: &MobileScanState,
        draft_id: Option<&str>,
        session_id: &str,
        page_ids: &[String],
        default_name: Option<&str>,
        hidden: bool,
    ) -> MobileResult<DraftMutationResult> {
        if page_ids.is_empty() {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.emptySources",
                "at least one pageId is required",
            ));
        }

        let mut items = Vec::with_capacity(page_ids.len());
        for pid in page_ids {
            let path = session_state.resolve_page_path(session_id, pid)?;
            let bytes = fs::read(&path).map_err(io_err)?;
            if bytes.is_empty() {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.scan.emptyImage",
                    pid.clone(),
                ));
            }
            if bytes.len() > MAX_IMPORT_IMAGE_BYTES {
                return Err(MobileError::with_detail(
                    MobileErrorCode::FileTooLarge,
                    "mobile.scan.imageTooLarge",
                    format!("{} bytes", bytes.len()),
                ));
            }
            let dims = inspect_image_header(&bytes)?;
            items.push((bytes, dims, None));
        }

        self.append_sources(
            draft_id,
            DraftSourceOrigin::DocumentScanner,
            items,
            default_name,
            hidden,
        )
    }

    /// Adds one imported photo into a draft, creating the draft when `draft_id` is `None`.
    /// When `detect_quad` is true, runs `scan_engine::detect_document` outside any draft lock.
    pub fn add_photo(
        &self,
        draft_id: Option<&str>,
        bytes: &[u8],
        default_name: Option<&str>,
        hidden: bool,
        detect_quad: bool,
    ) -> MobileResult<DraftMutationResult> {
        if bytes.is_empty() {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.emptyImage",
                "imported photo is empty",
            ));
        }
        if bytes.len() > MAX_IMPORT_IMAGE_BYTES {
            return Err(MobileError::with_detail(
                MobileErrorCode::FileTooLarge,
                "mobile.scan.imageTooLarge",
                format!("{} bytes", bytes.len()),
            ));
        }
        let dims = inspect_image_header(bytes)?;
        let quad = if detect_quad {
            scan_engine::detect_document(bytes)
                .ok()
                .filter(|d| d.found && d.quad != Quad::full_frame())
                .map(|d| d.quad)
        } else {
            None
        };
        self.append_sources(
            draft_id,
            DraftSourceOrigin::Photo,
            vec![(bytes.to_vec(), dims, quad)],
            default_name,
            hidden,
        )
    }

    fn append_sources(
        &self,
        draft_id: Option<&str>,
        origin: DraftSourceOrigin,
        items: Vec<(Vec<u8>, (u32, u32), Option<Quad>)>,
        default_name: Option<&str>,
        hidden: bool,
    ) -> MobileResult<DraftMutationResult> {
        let id = match draft_id {
            Some(existing) => {
                validate_opaque_id(existing, "draftId")?;
                existing.to_string()
            }
            None => Uuid::new_v4().to_string(),
        };
        let draft_mutex = self.draft_lock(&id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());

        let now = now_ms();
        let dir = self.drafts_root.join(&id);
        let mut draft = match draft_id {
            Some(existing) => self.load_valid_or_err(&dir, existing)?,
            None => DraftFile {
                format_version: DRAFT_FORMAT_VERSION,
                name: default_draft_name(default_name),
                created_at: now,
                updated_at: now,
                exported_at: None,
                hidden,
                sources: Vec::new(),
                pages: Vec::new(),
                pending_incoming_cleanup: Vec::new(),
            },
        };

        let sources_dir = dir.join(SOURCES_SUBDIR);
        fs::create_dir_all(&sources_dir).map_err(io_err)?;

        let mut added_source_ids = Vec::with_capacity(items.len());
        let mut added_page_ids = Vec::with_capacity(items.len());

        for (bytes, (width, height), quad) in items {
            let source_id = format!("src-{}", Uuid::new_v4().simple());
            let (ext, _) = detect_image_ext_and_mime(&bytes);
            let file_name = format!("{source_id}.{ext}");
            write_bytes_atomic(&sources_dir.join(&file_name), &bytes)?;

            let settings = SourceSettings::default();
            let new_pages = build_pages_for_source(&source_id, &settings, quad, false, false);
            for p in &new_pages {
                added_page_ids.push(p.id.clone());
            }
            added_source_ids.push(source_id.clone());

            draft.sources.push(DraftSource {
                id: source_id,
                file: file_name,
                sha256: sha256_hex(&bytes),
                origin,
                settings,
                diagnostics: SourceDiagnostics {
                    width,
                    height,
                    ..Default::default()
                },
            });
            draft.pages.extend(new_pages);
        }

        draft.updated_at = now_ms();
        draft.exported_at = None;
        self.write_draft_file(&dir, &draft)?;

        Ok(DraftMutationResult {
            draft: self.build_detail(&id, &dir, &draft),
            added_source_ids,
            added_page_ids,
        })
    }

    pub fn rename(&self, draft_id: &str, name: &str) -> MobileResult<DraftDetail> {
        let clean = sanitize_scan_file_name(name)?;
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let mut draft = self.load_valid_or_err(&dir, draft_id)?;
        draft.name = clean;
        draft.updated_at = now_ms();
        draft.exported_at = None;
        self.write_draft_file(&dir, &draft)?;
        Ok(self.build_detail(draft_id, &dir, &draft))
    }

    /// Updates a source's settings and rebuilds its pages according to spec sections 6.2, 6.3, 11:
    /// existing pages preserve their look and rotations (with Document -> Book adopting `Clear`
    /// when a page was still on `Original`), newly created pages take the source's default look,
    /// `possible_duplicate` flags are preserved from source diagnostics, spread requests without
    /// a split line run `detect_spine` (falling back to Single + `SplitFailed` if undetectable),
    /// and any dropped/stale OCR and cache files are pruned.
    pub fn update_source_settings(
        &self,
        draft_id: &str,
        source_id: &str,
        mut new_settings: SourceSettings,
    ) -> MobileResult<DraftDetail> {
        validate_source_settings(&new_settings)?;
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);

        // Resolve automatic spine detection outside the draft lock when Spread has no split line.
        let split_failed = if new_settings.layout == PageLayout::Spread
            && new_settings.split.is_none()
        {
            let src_path = {
                let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
                let draft = self.load_valid_or_err(&dir, draft_id)?;
                let src = draft
                    .sources
                    .iter()
                    .find(|s| s.id == source_id)
                    .ok_or_else(|| {
                        MobileError::with_detail(
                            MobileErrorCode::InvalidArgument,
                            "mobile.scan.sourceNotFound",
                            source_id.to_string(),
                        )
                    })?;
                Self::source_path(&dir, &src.file)?
            };
            let bytes = fs::read(&src_path).map_err(|e| {
                MobileError::with_detail(
                    MobileErrorCode::CorruptContainer,
                    "mobile.scan.pageDamaged",
                    e.to_string(),
                )
            })?;
            resolve_spread_settings(&bytes, &mut new_settings)
        } else {
            false
        };

        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let mut draft = self.load_valid_or_err(&dir, draft_id)?;

        let src_idx = draft
            .sources
            .iter()
            .position(|s| s.id == source_id)
            .ok_or_else(|| {
                MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.scan.sourceNotFound",
                    source_id.to_string(),
                )
            })?;

        let old_settings = draft.sources[src_idx].settings.clone();
        let switched_to_book =
            old_settings.kind == SourceKind::Document && new_settings.kind == SourceKind::Book;
        let default_look = default_look_for_source(new_settings.kind);

        let first_page_pos = draft
            .pages
            .iter()
            .position(|p| p.source_id == source_id)
            .unwrap_or(draft.pages.len());

        let old_pages: Vec<DraftPage> = draft
            .pages
            .iter()
            .filter(|p| p.source_id == source_id)
            .cloned()
            .collect();
        draft.pages.retain(|p| p.source_id != source_id);

        let is_possible_duplicate = draft.sources[src_idx].diagnostics.possible_duplicate
            || old_pages
                .iter()
                .any(|p| p.flags.contains(&PageFlag::PossibleDuplicate));
        draft.sources[src_idx].diagnostics.possible_duplicate = is_possible_duplicate;
        draft.sources[src_idx].diagnostics.split_failed = split_failed;

        let mut initial_flags = Vec::with_capacity(2);
        if split_failed {
            initial_flags.push(PageFlag::SplitFailed);
        }
        if is_possible_duplicate {
            initial_flags.push(PageFlag::PossibleDuplicate);
        }

        let inherited_look = |old: &DraftPage| -> Look {
            if switched_to_book && old.settings.look == Look::Original {
                Look::Clear
            } else {
                old.settings.look
            }
        };

        let target_parts: Vec<PagePart> = match new_settings.layout {
            PageLayout::Single => vec![PagePart::Whole],
            PageLayout::Spread => match new_settings.order {
                SpreadOrder::LeftFirst => vec![PagePart::Left, PagePart::Right],
                SpreadOrder::RightFirst => vec![PagePart::Right, PagePart::Left],
            },
        };

        let mut rebuilt = Vec::with_capacity(target_parts.len());
        let split_changed = old_settings.split != new_settings.split
            || old_settings.layout != new_settings.layout;

        for (idx, part) in target_parts.into_iter().enumerate() {
            // Prefer an old page with the exact same part; otherwise for index 0 inherit from
            // the first old page so single <-> spread preserves look & rotation.
            let matched_old = old_pages
                .iter()
                .find(|p| p.part == part)
                .or_else(|| if idx == 0 { old_pages.first() } else { None });

            let page = if let Some(prev) = matched_old {
                DraftPage {
                    id: prev.id.clone(),
                    source_id: source_id.to_string(),
                    part,
                    settings: PageSettings {
                        format_version: SETTINGS_FORMAT_VERSION,
                        part,
                        quad: if split_changed { None } else { prev.settings.quad },
                        fine_rotation: prev.settings.fine_rotation,
                        rotation90: prev.settings.rotation90,
                        look: inherited_look(prev),
                    },
                    flags: initial_flags.clone(),
                }
            } else {
                DraftPage {
                    id: format!("p-{}", Uuid::new_v4().simple()),
                    source_id: source_id.to_string(),
                    part,
                    settings: PageSettings {
                        format_version: SETTINGS_FORMAT_VERSION,
                        part,
                        quad: None,
                        fine_rotation: 0.0,
                        rotation90: Rotation90::Deg0,
                        look: default_look,
                    },
                    flags: initial_flags.clone(),
                }
            };
            rebuilt.push(page);
        }

        let insert_at = first_page_pos.min(draft.pages.len());
        draft.pages.splice(insert_at..insert_at, rebuilt);
        draft.sources[src_idx].settings = new_settings;
        draft.updated_at = now_ms();
        draft.exported_at = None;

        self.write_draft_file(&dir, &draft)?;
        self.prune_orphaned_ocr(&dir, &draft);
        self.prune_orphaned_cache(&dir, &draft);
        Ok(self.build_detail(draft_id, &dir, &draft))
    }

    pub fn update_page_settings(
        &self,
        draft_id: &str,
        page_id: &str,
        patch: PageSettingsPatch,
    ) -> MobileResult<DraftDetail> {
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let mut draft = self.load_valid_or_err(&dir, draft_id)?;

        let page_idx = draft
            .pages
            .iter()
            .position(|p| p.id == page_id)
            .ok_or_else(|| {
                MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.scan.pageNotFound",
                    page_id.to_string(),
                )
            })?;

        let source_kind = draft
            .sources
            .iter()
            .find(|s| s.id == draft.pages[page_idx].source_id)
            .map(|s| s.settings.kind)
            .unwrap_or(SourceKind::Document);

        let mut next = draft.pages[page_idx].settings.clone();
        if patch.reset == Some(true) {
            next = PageSettings {
                format_version: SETTINGS_FORMAT_VERSION,
                part: draft.pages[page_idx].part,
                quad: None,
                fine_rotation: 0.0,
                rotation90: Rotation90::Deg0,
                look: default_look_for_source(source_kind),
            };
        } else {
            if let Some(quad_opt) = patch.quad {
                next.quad = quad_opt;
            }
            if let Some(fine) = patch.fine_rotation {
                next.fine_rotation = fine;
            }
            if let Some(rot90) = patch.rotation90 {
                next.rotation90 = rot90;
            }
            if let Some(look) = patch.look {
                next.look = look;
            }
        }
        next.part = draft.pages[page_idx].part;
        validate_page_settings(&next)?;

        draft.pages[page_idx].settings = next;
        draft.updated_at = now_ms();
        draft.exported_at = None;
        self.write_draft_file(&dir, &draft)?;
        self.prune_orphaned_ocr(&dir, &draft);
        self.prune_orphaned_cache(&dir, &draft);
        Ok(self.build_detail(draft_id, &dir, &draft))
    }

    pub fn batch_update_pages(
        &self,
        draft_id: &str,
        page_ids: &[String],
        op: BatchPageOp,
    ) -> MobileResult<DraftDetail> {
        if page_ids.is_empty() {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.emptyPages",
                "at least one pageId is required",
            ));
        }
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let mut draft = self.load_valid_or_err(&dir, draft_id)?;
        let target_set: HashSet<&str> = page_ids.iter().map(String::as_str).collect();
        let mut touched = 0usize;
        for page in &mut draft.pages {
            if !target_set.contains(page.id.as_str()) {
                continue;
            }
            touched += 1;
            match op {
                BatchPageOp::RotateCw90 => {
                    page.settings.rotation90 = rotate_cw_90(page.settings.rotation90);
                }
                BatchPageOp::RotateCcw90 => {
                    page.settings.rotation90 = rotate_ccw_90(page.settings.rotation90);
                }
                BatchPageOp::SetLook { look } => {
                    page.settings.look = look;
                }
            }
        }
        if touched == 0 {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.pageNotFound",
                "none of the specified pageIds exist",
            ));
        }
        draft.updated_at = now_ms();
        draft.exported_at = None;
        self.write_draft_file(&dir, &draft)?;
        self.prune_orphaned_ocr(&dir, &draft);
        self.prune_orphaned_cache(&dir, &draft);
        Ok(self.build_detail(draft_id, &dir, &draft))
    }

    pub fn reorder_pages(&self, draft_id: &str, page_ids: &[String]) -> MobileResult<DraftDetail> {
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let mut draft = self.load_valid_or_err(&dir, draft_id)?;

        if page_ids.len() != draft.pages.len() {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.invalidPageOrder",
                "pageIds length must match current page count",
            ));
        }
        let mut by_id: HashMap<String, DraftPage> = draft
            .pages
            .drain(..)
            .map(|p| (p.id.clone(), p))
            .collect();
        let mut reordered = Vec::with_capacity(page_ids.len());
        for pid in page_ids {
            let page = by_id.remove(pid).ok_or_else(|| {
                MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.scan.invalidPageOrder",
                    format!("unknown or duplicate pageId {pid}"),
                )
            })?;
            reordered.push(page);
        }
        draft.pages = reordered;
        draft.updated_at = now_ms();
        draft.exported_at = None;
        self.write_draft_file(&dir, &draft)?;
        Ok(self.build_detail(draft_id, &dir, &draft))
    }

    /// Deletes one or more pages. When deleting the final remaining page(s), deletes the draft
    /// directory and releases its open lock, returning `draft_deleted: true`.
    pub fn delete_pages(&self, draft_id: &str, page_ids: &[String]) -> MobileResult<DraftDetail> {
        if page_ids.is_empty() {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.emptyPages",
                "at least one pageId is required",
            ));
        }
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let mut draft = self.load_valid_or_err(&dir, draft_id)?;
        let remove_set: HashSet<&str> = page_ids.iter().map(String::as_str).collect();
        let before = draft.pages.len();
        draft.pages.retain(|p| !remove_set.contains(p.id.as_str()));
        if draft.pages.len() == before {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.pageNotFound",
                "none of the specified pageIds exist",
            ));
        }

        if draft.pages.is_empty() {
            self.open_locks
                .lock()
                .unwrap_or_else(|p| p.into_inner())
                .remove(draft_id);
            let _ = fs::remove_dir_all(&dir);
            self.remove_draft_lock_entry(draft_id);
            return Ok(DraftDetail {
                id: draft_id.to_string(),
                format_version: draft.format_version,
                name: draft.name,
                created_at: draft.created_at,
                updated_at: now_ms(),
                exported_at: None,
                hidden: draft.hidden,
                sources: Vec::new(),
                pages: Vec::new(),
                has_damaged_pages: false,
                damaged_page_ids: Vec::new(),
                draft_deleted: true,
            });
        }

        // Remove unreferenced sources and their image files.
        let used_sources: HashSet<&str> =
            draft.pages.iter().map(|p| p.source_id.as_str()).collect();
        let removed_files: Vec<String> = draft
            .sources
            .iter()
            .filter(|s| !used_sources.contains(s.id.as_str()))
            .map(|s| s.file.clone())
            .collect();
        draft
            .sources
            .retain(|s| used_sources.contains(s.id.as_str()));
        for file in removed_files {
            if let Ok(path) = Self::source_path(&dir, &file) {
                let _ = fs::remove_file(path);
            }
        }

        draft.updated_at = now_ms();
        draft.exported_at = None;
        self.write_draft_file(&dir, &draft)?;
        self.prune_orphaned_ocr(&dir, &draft);
        self.prune_orphaned_cache(&dir, &draft);
        Ok(self.build_detail(draft_id, &dir, &draft))
    }

    fn find_page_and_source<'a>(
        draft: &'a DraftFile,
        page_id: &str,
    ) -> MobileResult<(&'a DraftPage, &'a DraftSource)> {
        let page = draft
            .pages
            .iter()
            .find(|p| p.id == page_id)
            .ok_or_else(|| {
                MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.scan.pageNotFound",
                    page_id.to_string(),
                )
            })?;
        let source = draft
            .sources
            .iter()
            .find(|s| s.id == page.source_id)
            .ok_or_else(|| {
                MobileError::with_detail(
                    MobileErrorCode::CorruptContainer,
                    "mobile.scan.pageDamaged",
                    page.source_id.clone(),
                )
            })?;
        Ok((page, source))
    }

    /// Renders a page (or reads it from disk cache) without holding any draft lock.
    fn compute_render_unlocked(
        dir: &Path,
        source: &DraftSource,
        page: &DraftPage,
        quality: Quality,
    ) -> MobileResult<(Vec<u8>, String, String, RenderDiagnostics, PathBuf)> {
        let ckey = scan_engine::cache_key(&source.sha256, &source.settings, &page.settings);
        let rkey =
            scan_engine::render_cache_key(&source.sha256, &source.settings, &page.settings, quality);
        let cache_dir = dir.join(CACHE_SUBDIR);
        let cached_jpg = cache_dir.join(format!("{rkey}.jpg"));
        let cached_diag = cache_dir.join(format!("{rkey}.diag.json"));

        if let (Ok(bytes), Ok(diag_str)) = (fs::read(&cached_jpg), fs::read_to_string(&cached_diag))
            && let Ok(diag) = serde_json::from_str::<RenderDiagnostics>(&diag_str)
        {
            let enriched = enrich_render_diagnostics(diag, &source.diagnostics);
            return Ok((bytes, rkey, ckey, enriched, cached_jpg));
        }

        let src_path = Self::source_path(dir, &source.file)?;
        let src_bytes = fs::read(&src_path).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::CorruptContainer,
                "mobile.scan.pageDamaged",
                e.to_string(),
            )
        })?;
        let out = scan_engine::render(&src_bytes, &source.settings, &page.settings, quality)
            .map_err(map_engine_error)?;
        let enriched = enrich_render_diagnostics(out.diagnostics, &source.diagnostics);

        if enriched.passthrough {
            return Ok((out.bytes, rkey, ckey, enriched, src_path));
        }

        let _ = write_bytes_atomic(&cached_jpg, &out.bytes);
        if let Ok(diag_json) = serde_json::to_vec(&enriched) {
            let _ = write_bytes_atomic(&cached_diag, &diag_json);
        }
        Ok((out.bytes, rkey, ckey, enriched, cached_jpg))
    }

    pub fn render_page(
        &self,
        draft_id: &str,
        page_id: &str,
        quality: Quality,
    ) -> MobileResult<DraftRenderedPage> {
        let dir = self.draft_dir(draft_id)?;
        let (page, source) = {
            let draft_mutex = self.draft_lock(draft_id);
            let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
            let draft = self.load_valid_or_err(&dir, draft_id)?;
            let (p, s) = Self::find_page_and_source(&draft, page_id)?;
            (p.clone(), s.clone())
        };
        let (bytes, cache_key, ckey, diagnostics, _) =
            Self::compute_render_unlocked(&dir, &source, &page, quality)?;
        let flags = self.sync_page_flags_if_current(draft_id, &dir, page_id, &ckey, &diagnostics)?;
        Ok(DraftRenderedPage {
            bytes_base64: B64.encode(bytes),
            cache_key,
            diagnostics,
            flags,
        })
    }

    /// Renders a draft page as JPEG and stages it inside `MobileScanState`'s native export temp
    /// session so per-page save/share and streaming ZIP export (`mobile_scan_save_page_copy`,
    /// `mobile_scan_share_page`, `mobile_scan_export_pages_zip`) work directly from disk.
    pub fn stage_jpeg_output(
        &self,
        session_state: &MobileScanState,
        draft_id: &str,
        page_id: &str,
        quality: Quality,
        session_id: Option<&str>,
    ) -> MobileResult<DraftStagedJpegResult> {
        let dir = self.draft_dir(draft_id)?;
        let (page, source) = {
            let draft_mutex = self.draft_lock(draft_id);
            let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
            let draft = self.load_valid_or_err(&dir, draft_id)?;
            let (p, s) = Self::find_page_and_source(&draft, page_id)?;
            (p.clone(), s.clone())
        };
        let (bytes, cache_key, ckey, diagnostics, disk_path) =
            Self::compute_render_unlocked(&dir, &source, &page, quality)?;
        let flags = self.sync_page_flags_if_current(draft_id, &dir, page_id, &ckey, &diagnostics)?;

        let (sid, out_dir, _idx) = session_state.ensure_session(session_id)?;
        let file_name = format!("out-{}.jpg", Uuid::new_v4().simple());
        let dest = out_dir.join(&file_name);

        let is_jpeg = bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xD8;
        let size_bytes = if is_jpeg && disk_path.is_file() {
            fs::copy(&disk_path, &dest).map_err(io_err)?
        } else if is_jpeg {
            fs::write(&dest, &bytes).map_err(io_err)?;
            bytes.len() as u64
        } else {
            // Passthrough PNG with default settings: transcode to upright baseline JPEG.
            let jpeg_bytes =
                scan_engine::encode_upright_jpeg(&bytes, ORIGINAL_REENCODE_JPEG_QUALITY)
                    .map_err(map_engine_error)?;
            fs::write(&dest, &jpeg_bytes).map_err(io_err)?;
            jpeg_bytes.len() as u64
        };

        if !session_state.has_session(&sid) {
            let _ = fs::remove_dir_all(&out_dir);
            return Err(MobileError::with_detail(
                MobileErrorCode::UserCancelled,
                "mobile.scan.cancelled",
                "scan session was discarded",
            ));
        }

        Ok(DraftStagedJpegResult {
            session_id: sid,
            page_id: file_name,
            size_bytes,
            cache_key,
            diagnostics,
            flags,
        })
    }

    /// Reads the untouched immutable original image for a source (used by the re-crop editor).
    pub fn read_source(&self, draft_id: &str, source_id: &str) -> MobileResult<DraftSourceBytes> {
        let dir = self.draft_dir(draft_id)?;
        let path = {
            let draft_mutex = self.draft_lock(draft_id);
            let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
            let draft = self.load_valid_or_err(&dir, draft_id)?;
            let source = draft
                .sources
                .iter()
                .find(|s| s.id == source_id)
                .ok_or_else(|| {
                    MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.scan.sourceNotFound",
                        source_id.to_string(),
                    )
                })?;
            Self::source_path(&dir, &source.file)?
        };
        let bytes = fs::read(&path).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::CorruptContainer,
                "mobile.scan.pageDamaged",
                e.to_string(),
            )
        })?;
        let (width, height) = inspect_image_header(&bytes)?;
        let (_, mime) = detect_image_ext_and_mime(&bytes);
        Ok(DraftSourceBytes {
            bytes_base64: B64.encode(bytes),
            mime: mime.to_string(),
            width,
            height,
        })
    }

    pub fn thumbnail(
        &self,
        draft_id: &str,
        page_id: &str,
        max_long_side: Option<u32>,
    ) -> MobileResult<DraftThumbnail> {
        let dir = self.draft_dir(draft_id)?;
        let (page, source) = {
            let draft_mutex = self.draft_lock(draft_id);
            let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
            let draft = self.load_valid_or_err(&dir, draft_id)?;
            let (p, s) = Self::find_page_and_source(&draft, page_id)?;
            (p.clone(), s.clone())
        };
        let (bytes_base64, width, height, ckey, diagnostics) = Self::compute_thumbnail_unlocked(
            &dir,
            &source,
            &page,
            max_long_side.unwrap_or(DEFAULT_THUMB_MAX_LONG_SIDE),
        )?;
        let flags = self.sync_page_flags_if_current(draft_id, &dir, page_id, &ckey, &diagnostics)?;
        Ok(DraftThumbnail {
            bytes_base64,
            width,
            height,
            diagnostics,
            flags,
        })
    }

    pub fn read_ocr(&self, draft_id: &str, page_id: &str) -> MobileResult<DraftOcrCacheRead> {
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let draft = self.load_valid_or_err(&dir, draft_id)?;
        let (page, source) = Self::find_page_and_source(&draft, page_id)?;
        let key = scan_engine::cache_key(&source.sha256, &source.settings, &page.settings);
        let ocr_path = dir.join(OCR_SUBDIR).join(format!("{key}.json"));
        if let Ok(text) = fs::read_to_string(&ocr_path)
            && let Ok(stored) = serde_json::from_str::<StoredOcrFile>(&text)
            && stored.format_version == DRAFT_FORMAT_VERSION
            && stored.key == key
        {
            return Ok(DraftOcrCacheRead {
                cache_key: key,
                hit: true,
                lines: Some(stored.lines),
            });
        }
        Ok(DraftOcrCacheRead {
            cache_key: key,
            hit: false,
            lines: None,
        })
    }

    pub fn write_ocr(
        &self,
        draft_id: &str,
        page_id: &str,
        lines: &[NativeOcrLine],
    ) -> MobileResult<DraftOcrCacheWrite> {
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let draft = self.load_valid_or_err(&dir, draft_id)?;
        let (page, source) = Self::find_page_and_source(&draft, page_id)?;
        let key = scan_engine::cache_key(&source.sha256, &source.settings, &page.settings);
        let stored = StoredOcrFile {
            format_version: DRAFT_FORMAT_VERSION,
            key: key.clone(),
            lines: lines.to_vec(),
        };
        let json = serde_json::to_vec(&stored).map_err(io_err)?;
        write_bytes_atomic(&dir.join(OCR_SUBDIR).join(format!("{key}.json")), &json)?;
        Ok(DraftOcrCacheWrite {
            cache_key: key,
            ok: true,
        })
    }

    /// Runs on-device OCR on a draft page with automatic cache reuse keyed by `scan_engine::cache_key`.
    /// Rendering and native OCR both execute without holding any draft lock.
    pub fn recognize_page(
        &self,
        draft_id: &str,
        page_id: &str,
        scan_bridge: &dyn NativeScanBridge,
        preferred_langs: &[String],
    ) -> MobileResult<DraftRecognizeResult> {
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);
        let (page, source, key) = {
            let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
            let draft = self.load_valid_or_err(&dir, draft_id)?;
            let (p, s) = Self::find_page_and_source(&draft, page_id)?;
            let key = scan_engine::cache_key(&s.sha256, &s.settings, &p.settings);
            let ocr_path = dir.join(OCR_SUBDIR).join(format!("{key}.json"));
            if let Ok(text) = fs::read_to_string(&ocr_path)
                && let Ok(stored) = serde_json::from_str::<StoredOcrFile>(&text)
                && stored.format_version == DRAFT_FORMAT_VERSION
                && stored.key == key
            {
                return Ok(DraftRecognizeResult {
                    cache_key: key,
                    cached: true,
                    lines: stored.lines,
                });
            }
            (p.clone(), s.clone(), key)
        };

        let (_, _, _, _, image_path) =
            Self::compute_render_unlocked(&dir, &source, &page, Quality::Original)?;
        let lines = scan_bridge
            .recognize_text(&image_path, preferred_langs)
            .map_err(map_scan_error)?;

        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        let stored = StoredOcrFile {
            format_version: DRAFT_FORMAT_VERSION,
            key: key.clone(),
            lines: lines.clone(),
        };
        let json = serde_json::to_vec(&stored).map_err(io_err)?;
        write_bytes_atomic(&dir.join(OCR_SUBDIR).join(format!("{key}.json")), &json)?;
        Ok(DraftRecognizeResult {
            cache_key: key,
            cached: false,
            lines,
        })
    }

    pub fn mark_exported(
        &self,
        draft_id: &str,
        exported_name: Option<&str>,
    ) -> MobileResult<DraftDetail> {
        let dir = self.draft_dir(draft_id)?;
        let detail = {
            let draft_mutex = self.draft_lock(draft_id);
            let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
            let mut draft = self.load_valid_or_err(&dir, draft_id)?;
            draft.exported_at = Some(now_ms());
            self.write_draft_file(&dir, &draft)?;
            self.build_detail(draft_id, &dir, &draft)
        };
        if let Some(name) = exported_name {
            let _rn_guard = self
                .recent_names_lock
                .lock()
                .unwrap_or_else(|p| p.into_inner());
            let _ = self.record_recent_name_locked(name);
        }
        Ok(detail)
    }

    fn load_recent_names_locked(&self) -> Vec<String> {
        let Ok(text) = fs::read_to_string(&self.recent_names_path) else {
            return Vec::new();
        };
        let Ok(stored) = serde_json::from_str::<StoredRecentNames>(&text) else {
            return Vec::new();
        };
        if stored.format_version != DRAFT_FORMAT_VERSION {
            return Vec::new();
        }
        stored
            .names
            .into_iter()
            .take(MAX_RECENT_EXPORT_NAMES)
            .collect()
    }

    fn record_recent_name_locked(&self, raw_name: &str) -> MobileResult<Vec<String>> {
        let clean = sanitize_scan_file_name(raw_name)?;
        let mut names = self.load_recent_names_locked();
        names.retain(|existing| existing != &clean);
        names.insert(0, clean);
        names.truncate(MAX_RECENT_EXPORT_NAMES);
        fs::create_dir_all(&self.app_data_dir).map_err(io_err)?;
        let stored = StoredRecentNames {
            format_version: DRAFT_FORMAT_VERSION,
            names: names.clone(),
        };
        let json = serde_json::to_vec_pretty(&stored).map_err(io_err)?;
        write_bytes_atomic(&self.recent_names_path, &json)?;
        Ok(names)
    }

    pub fn recent_names(&self) -> MobileResult<Vec<String>> {
        let _guard = self
            .recent_names_lock
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        Ok(self.load_recent_names_locked())
    }

    pub fn record_recent_name(&self, name: &str) -> MobileResult<Vec<String>> {
        let _guard = self
            .recent_names_lock
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        self.record_recent_name_locked(name)
    }

    pub fn delete(&self, draft_id: &str) -> MobileResult<()> {
        let dir = self.draft_dir(draft_id)?;
        let draft_mutex = self.draft_lock(draft_id);
        let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
        if self
            .open_locks
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .contains_key(draft_id)
        {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.draftAlreadyOpen",
                draft_id.to_string(),
            ));
        }
        if Self::has_active_incoming_temp(&dir) {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.draftBusy",
                draft_id.to_string(),
            ));
        }
        let res = match fs::remove_dir_all(&dir) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(io_err(e)),
        };
        self.remove_draft_lock_entry(draft_id);
        res
    }

    /// Permanently deletes all visible unlocked, non-capturing drafts while keeping
    /// `<app_data>/scan-drafts/` intact so its iOS backup-exclusion attribute remains preserved.
    /// Drafts currently open or receiving active book-camera temp files are skipped and counted.
    pub fn delete_all(&self) -> MobileResult<DraftDeleteAllResult> {
        let Ok(entries) = fs::read_dir(&self.drafts_root) else {
            return Ok(DraftDeleteAllResult {
                deleted_count: 0,
                freed_bytes: 0,
                skipped_count: 0,
            });
        };
        let mut deleted_count = 0usize;
        let mut freed_bytes = 0u64;
        let mut skipped_count = 0usize;
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            let Some(id) = dir.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let draft_mutex = self.draft_lock(id);
            let _guard = draft_mutex.lock().unwrap_or_else(|p| p.into_inner());
            if dir.join(HIDDEN_MARKER_FILE).exists() {
                continue;
            }
            if matches!(self.read_draft_file(&dir), Ok(LoadedDraft::Valid(d)) if d.hidden) {
                continue;
            }
            let is_locked = self
                .open_locks
                .lock()
                .unwrap_or_else(|p| p.into_inner())
                .contains_key(id);
            if is_locked || Self::has_active_incoming_temp(&dir) {
                skipped_count += 1;
                continue;
            }
            let size = dir_size(&dir);
            if fs::remove_dir_all(&dir).is_ok() {
                self.remove_draft_lock_entry(id);
                deleted_count += 1;
                freed_bytes = freed_bytes.saturating_add(size);
            }
        }
        Ok(DraftDeleteAllResult {
            deleted_count,
            freed_bytes,
            skipped_count,
        })
    }

    /// Reports the count and total disk usage of visible (non-hidden, non-empty) drafts.
    pub fn storage_usage(&self) -> MobileResult<DraftStorageUsage> {
        let Ok(entries) = fs::read_dir(&self.drafts_root) else {
            return Ok(DraftStorageUsage {
                draft_count: 0,
                total_bytes: 0,
            });
        };
        let mut draft_count = 0usize;
        let mut total_bytes = 0u64;
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            if dir.join(HIDDEN_MARKER_FILE).exists() {
                continue;
            }
            if matches!(self.read_draft_file(&dir), Ok(LoadedDraft::Valid(d)) if d.hidden || d.pages.is_empty())
            {
                continue;
            }
            draft_count += 1;
            total_bytes = total_bytes.saturating_add(dir_size(&dir));
        }
        Ok(DraftStorageUsage {
            draft_count,
            total_bytes,
        })
    }
}
