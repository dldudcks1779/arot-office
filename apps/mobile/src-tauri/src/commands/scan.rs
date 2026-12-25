//! Mobile v2 track V2 (document scan and on-device OCR) Tauri commands.
//!
//! Temporary scanned pages live under `<cache>/ieum-tmp/scan/<sessionId>/` so they are
//! automatically covered by T6 storage accounting and stale-temp cleanup, and are deleted
//! immediately when the scan flow closes (`mobile_scan_discard_session`).
//!
//! Save-copy and share commands use `NativeFileBridge` directly and never touch the active
//! document session, recent documents list, or recovery copies.

pub mod book;
pub mod draft_commands;
pub mod draft_store;

pub use book::*;
pub use draft_commands::*;
pub use draft_store::{
    BatchPageOp, DRAFT_FORMAT_VERSION, DraftAdoptSessionResult, DraftDeleteAllResult, DraftDetail,
    DraftFile, DraftIncomingTarget, DraftIngestResult, DraftMutationResult, DraftOcrCacheRead,
    DraftOcrCacheWrite, DraftOpenResult, DraftPage, DraftPageView, DraftRecentNames,
    DraftRecognizeResult, DraftRenderedPage, DraftSource, DraftSourceBytes, DraftSourceOrigin,
    DraftStagedJpegResult, DraftStorageUsage, DraftSummary, DraftThumbnail,
    MAX_RECENT_EXPORT_NAMES, PageFlag, PageSettingsPatch, SCAN_DRAFTS_DIR_NAME, ScanDraftStore,
    SourceDiagnostics,
};

use crate::commands::files::OkResult;
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_ieum_mobile::fs::{
    NativeFileBridge, NativeFsError, NativeFsErrorKind, write_new_uri_from_file,
};
use tauri_plugin_ieum_mobile::scan::{
    NativeOcrLine, NativeScanBridge, NativeScanError, NativeScanErrorKind, ScanCapability,
    ScannedPageFile,
};
use tauri_plugin_ieum_mobile::{resolve_file_bridge, resolve_scan_bridge};
use uuid::Uuid;

/// Relative temp root under the platform cache directory (shared with T6 storage cleanup).
pub const SCAN_TEMP_RELATIVE_DIR: &str = "ieum-tmp/scan";

/// Maximum imported image payload (30 MiB) to guard WebView/IPC memory.
pub(in crate::commands::scan) const MAX_IMPORT_IMAGE_BYTES: usize = 30 * 1024 * 1024;

/// Allowed output MIME types for document scan results.
pub const SCAN_ALLOWED_MIMES: [&str; 5] = [
    "application/pdf",
    "image/jpeg",
    "text/plain",
    "text/markdown",
    "application/zip",
];

#[derive(Debug, Clone)]
struct ScanSessionEntry {
    dir: PathBuf,
    next_page_index: u32,
}

/// Managed scan session directory registry.
pub struct MobileScanState {
    temp_root: PathBuf,
    sessions: Mutex<HashMap<String, ScanSessionEntry>>,
}

impl MobileScanState {
    pub fn new(temp_root: PathBuf) -> Self {
        // No scan session can be alive at app startup; wipe any temp folders left by a prior run.
        let _ = fs::remove_dir_all(&temp_root);
        Self {
            temp_root,
            sessions: Mutex::new(HashMap::new()),
        }
    }

    pub fn for_bridge(file_bridge: &dyn NativeFileBridge) -> Self {
        let root = file_bridge
            .native_dirs()
            .map(|dirs| dirs.cache_dir.join(SCAN_TEMP_RELATIVE_DIR))
            .unwrap_or_else(|_| std::env::temp_dir().join(SCAN_TEMP_RELATIVE_DIR));
        Self::new(root)
    }

    pub(in crate::commands::scan) fn ensure_session(
        &self,
        session_id: Option<&str>,
    ) -> MobileResult<(String, PathBuf, u32)> {
        let mut guard = self.sessions.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(id) = session_id {
            validate_opaque_id(id, "sessionId")?;
            let entry = guard.get(id).ok_or_else(|| {
                MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.scan.sessionNotFound",
                    id.to_string(),
                )
            })?;
            return Ok((id.to_string(), entry.dir.clone(), entry.next_page_index));
        }

        let id = Uuid::new_v4().to_string();
        let dir = self.temp_root.join(&id);
        fs::create_dir_all(&dir).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.scan.ioError", e.to_string())
        })?;
        guard.insert(
            id.clone(),
            ScanSessionEntry {
                dir: dir.clone(),
                next_page_index: 1,
            },
        );
        Ok((id, dir, 1))
    }

    pub(in crate::commands::scan) fn has_session(&self, session_id: &str) -> bool {
        let guard = self.sessions.lock().unwrap_or_else(|p| p.into_inner());
        guard.contains_key(session_id)
    }

    fn advance_session(&self, session_id: &str, added: u32) -> bool {
        let mut guard = self.sessions.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(entry) = guard.get_mut(session_id) {
            entry.next_page_index = entry.next_page_index.saturating_add(added);
            true
        } else {
            false
        }
    }

    pub(in crate::commands::scan) fn resolve_page_path(
        &self,
        session_id: &str,
        page_id: &str,
    ) -> MobileResult<PathBuf> {
        validate_opaque_id(session_id, "sessionId")?;
        validate_page_file_name(page_id)?;
        let dir = {
            let guard = self.sessions.lock().unwrap_or_else(|p| p.into_inner());
            guard
                .get(session_id)
                .map(|entry| entry.dir.clone())
                .ok_or_else(|| {
                    MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.scan.sessionNotFound",
                        session_id.to_string(),
                    )
                })?
        };
        let candidate = dir.join(page_id);
        let canon_dir = fs::canonicalize(&dir).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.scan.ioError", e.to_string())
        })?;
        let canon_file = fs::canonicalize(&candidate).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InvalidArgument, "mobile.scan.pageNotFound", e.to_string())
        })?;
        if !canon_file.starts_with(&canon_dir) || !canon_file.is_file() {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.invalidPageId",
                page_id.to_string(),
            ));
        }
        Ok(canon_file)
    }

    pub fn discard_session(&self, session_id: &str) -> MobileResult<()> {
        validate_opaque_id(session_id, "sessionId")?;
        let dir = {
            let mut guard = self.sessions.lock().unwrap_or_else(|p| p.into_inner());
            guard
                .remove(session_id)
                .map(|entry| entry.dir)
                .unwrap_or_else(|| self.temp_root.join(session_id))
        };
        let _ = fs::remove_dir_all(&dir);
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanPageMeta {
    pub page_id: String,
    pub width: u32,
    pub height: u32,
    pub thumb_base64: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanLaunchResult {
    pub session_id: String,
    pub pages: Vec<ScanPageMeta>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanImportImageResult {
    pub session_id: String,
    pub page: ScanPageMeta,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanPageBytesResult {
    pub bytes_base64: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanOcrResult {
    pub lines: Vec<NativeOcrLine>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanSaveCopyResult {
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanStagedPageResult {
    pub page_id: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanZipPageEntry {
    pub page_id: String,
    pub entry_name: String,
}

pub(in crate::commands::scan) fn validate_opaque_id(value: &str, field: &str) -> MobileResult<()> {
    let valid = !value.is_empty()
        && value.len() <= 128
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !valid {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.invalidId",
            format!("invalid {field}"),
        ));
    }
    Ok(())
}

fn validate_page_file_name(page_id: &str) -> MobileResult<()> {
    let valid = !page_id.is_empty()
        && page_id.len() <= 64
        && !page_id.contains('/')
        && !page_id.contains('\\')
        && !page_id.contains("..")
        && page_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
    if !valid {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.invalidPageId",
            page_id.to_string(),
        ));
    }
    Ok(())
}

pub(in crate::commands::scan) fn map_scan_error(err: NativeScanError) -> MobileError {
    match err.kind {
        NativeScanErrorKind::UserCancelled => {
            MobileError::with_detail(MobileErrorCode::UserCancelled, "mobile.scan.cancelled", err.detail)
        }
        NativeScanErrorKind::PermissionDenied => MobileError::with_detail(
            MobileErrorCode::PermissionDenied,
            "mobile.scan.permissionDenied",
            err.detail,
        ),
        NativeScanErrorKind::Unsupported => MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.unsupported",
            err.detail,
        ),
        NativeScanErrorKind::OfflineModelRequired => MobileError::with_detail(
            MobileErrorCode::NetworkError,
            "mobile.scan.offlineModelRequired",
            err.detail,
        ),
        NativeScanErrorKind::IoError => {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.scan.ioError", err.detail)
        }
        NativeScanErrorKind::InternalError => {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.scan.failed", err.detail)
        }
    }
}

fn map_fs_error(err: NativeFsError) -> MobileError {
    match err.kind {
        NativeFsErrorKind::UserCancelled => {
            MobileError::with_detail(MobileErrorCode::UserCancelled, "mobile.fs.cancelled", err.detail)
        }
        NativeFsErrorKind::PermissionDenied => MobileError::with_detail(
            MobileErrorCode::PermissionDenied,
            "mobile.fs.permissionDenied",
            err.detail,
        ),
        NativeFsErrorKind::ReadOnlyUri => {
            MobileError::with_detail(MobileErrorCode::ReadOnlyUri, "mobile.fs.readOnly", err.detail)
        }
        NativeFsErrorKind::IoError => {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", err.detail)
        }
    }
}

/// Removes path separators and control characters and trims the ends.
pub fn sanitize_scan_file_name(name: &str) -> MobileResult<String> {
    let cleaned: String = name
        .chars()
        .filter(|c| *c != '/' && *c != '\\' && !c.is_control())
        .collect();
    let cleaned = cleaned.trim();
    if cleaned.is_empty() || cleaned.chars().all(|c| c == '.') {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.invalidName",
            "result file name is empty",
        ));
    }
    Ok(cleaned.to_string())
}

fn prepare_output(suggested_name: &str, mime: &str, bytes_base64: &str) -> MobileResult<(String, Vec<u8>)> {
    if !SCAN_ALLOWED_MIMES.contains(&mime) {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.mimeNotAllowed",
            mime.to_string(),
        ));
    }
    let name = sanitize_scan_file_name(suggested_name)?;
    let bytes = B64.decode(bytes_base64).map_err(|e| {
        MobileError::with_detail(MobileErrorCode::InvalidArgument, "mobile.decode.base64", e.to_string())
    })?;
    Ok((name, bytes))
}

fn to_page_meta(file: ScannedPageFile) -> MobileResult<ScanPageMeta> {
    validate_page_file_name(&file.file_name)?;
    Ok(ScanPageMeta {
        page_id: file.file_name,
        width: file.width,
        height: file.height,
        thumb_base64: file.thumb_base64,
    })
}

pub fn launch_scan_impl(
    state: &MobileScanState,
    scan_bridge: &dyn NativeScanBridge,
    session_id: Option<&str>,
) -> MobileResult<ScanLaunchResult> {
    let created_new = session_id.is_none();
    let (id, dir, start_index) = state.ensure_session(session_id)?;
    let scanned = match scan_bridge.launch_scanner(&dir, start_index) {
        Ok(pages) => pages,
        Err(err) => {
            if created_new || !state.has_session(&id) {
                let _ = state.discard_session(&id);
            }
            return Err(map_scan_error(err));
        }
    };
    let count = scanned.len() as u32;
    let mut pages = Vec::with_capacity(scanned.len());
    for file in scanned {
        pages.push(to_page_meta(file)?);
    }
    if !state.advance_session(&id, count) {
        let _ = fs::remove_dir_all(&dir);
        return Err(MobileError::with_detail(
            MobileErrorCode::UserCancelled,
            "mobile.scan.cancelled",
            "scan session was discarded",
        ));
    }
    Ok(ScanLaunchResult {
        session_id: id,
        pages,
    })
}

pub fn import_scan_image_impl(
    state: &MobileScanState,
    session_id: Option<&str>,
    bytes_base64: &str,
    width: u32,
    height: u32,
    thumb_base64: String,
) -> MobileResult<ScanImportImageResult> {
    let bytes = B64.decode(bytes_base64).map_err(|e| {
        MobileError::with_detail(MobileErrorCode::InvalidArgument, "mobile.decode.base64", e.to_string())
    })?;
    if bytes.is_empty() {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.emptyImage",
            "imported image is empty",
        ));
    }
    if bytes.len() > MAX_IMPORT_IMAGE_BYTES {
        return Err(MobileError::with_detail(
            MobileErrorCode::FileTooLarge,
            "mobile.scan.imageTooLarge",
            format!("{} bytes", bytes.len()),
        ));
    }
    let created_new = session_id.is_none();
    let (id, dir, page_index) = state.ensure_session(session_id)?;
    let file_name = format!("page-{page_index:03}.jpg");
    let dest = dir.join(&file_name);
    if let Err(e) = fs::write(&dest, &bytes) {
        if created_new || !state.has_session(&id) {
            let _ = state.discard_session(&id);
        }
        return Err(MobileError::with_detail(
            MobileErrorCode::InternalError,
            "mobile.scan.ioError",
            e.to_string(),
        ));
    }
    if !state.advance_session(&id, 1) {
        let _ = fs::remove_dir_all(&dir);
        return Err(MobileError::with_detail(
            MobileErrorCode::UserCancelled,
            "mobile.scan.cancelled",
            "scan session was discarded",
        ));
    }
    Ok(ScanImportImageResult {
        session_id: id,
        page: ScanPageMeta {
            page_id: file_name,
            width: width.max(1),
            height: height.max(1),
            thumb_base64,
        },
    })
}

pub fn read_scan_page_impl(
    state: &MobileScanState,
    session_id: &str,
    page_id: &str,
) -> MobileResult<ScanPageBytesResult> {
    let path = state.resolve_page_path(session_id, page_id)?;
    let bytes = fs::read(&path).map_err(|e| {
        MobileError::with_detail(MobileErrorCode::InternalError, "mobile.scan.ioError", e.to_string())
    })?;
    Ok(ScanPageBytesResult {
        bytes_base64: B64.encode(bytes),
    })
}

pub fn recognize_scan_page_impl(
    state: &MobileScanState,
    scan_bridge: &dyn NativeScanBridge,
    session_id: &str,
    page_id: &str,
    preferred_langs: &[String],
) -> MobileResult<ScanOcrResult> {
    let path = state.resolve_page_path(session_id, page_id)?;
    let lines = scan_bridge
        .recognize_text(&path, preferred_langs)
        .map_err(map_scan_error)?;
    Ok(ScanOcrResult { lines })
}

pub fn save_scan_result_copy(
    bridge: &dyn NativeFileBridge,
    suggested_name: &str,
    mime: &str,
    bytes_base64: &str,
) -> MobileResult<ScanSaveCopyResult> {
    let (name, bytes) = prepare_output(suggested_name, mime, bytes_base64)?;
    let picked = bridge.create_save_file(&name, mime).map_err(map_fs_error)?;
    bridge
        .write_uri_bytes_atomic(&picked.uri, &bytes)
        .map_err(map_fs_error)?;
    let saved_name = if picked.name.trim().is_empty() {
        name
    } else {
        picked.name
    };
    Ok(ScanSaveCopyResult { name: saved_name })
}

pub fn share_scan_result(
    bridge: &dyn NativeFileBridge,
    suggested_name: &str,
    mime: &str,
    bytes_base64: &str,
) -> MobileResult<()> {
    let (name, bytes) = prepare_output(suggested_name, mime, bytes_base64)?;
    bridge
        .share_file_bytes(&name, mime, &bytes)
        .map_err(map_fs_error)
}

/// Stages a JPEG output inside an active scan session so multi-page JPEG results stay on disk.
/// When `bytes_base64` is `None`, stats the existing `source_page_id` in place with zero copying.
pub fn stage_scan_jpeg_output_impl(
    state: &MobileScanState,
    session_id: &str,
    source_page_id: Option<&str>,
    bytes_base64: Option<&str>,
) -> MobileResult<ScanStagedPageResult> {
    if let Some(encoded) = bytes_base64 {
        let bytes = B64.decode(encoded).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.decode.base64",
                e.to_string(),
            )
        })?;
        if bytes.is_empty() {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.scan.emptyImage",
                "staged JPEG is empty",
            ));
        }
        let (_id, dir, _idx) = state.ensure_session(Some(session_id))?;
        let file_name = format!("out-{}.jpg", Uuid::new_v4().simple());
        let dest = dir.join(&file_name);
        fs::write(&dest, &bytes).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.scan.ioError",
                e.to_string(),
            )
        })?;
        if !state.has_session(session_id) {
            let _ = fs::remove_dir_all(&dir);
            return Err(MobileError::with_detail(
                MobileErrorCode::UserCancelled,
                "mobile.scan.cancelled",
                "scan session was discarded",
            ));
        }
        return Ok(ScanStagedPageResult {
            page_id: file_name,
            size_bytes: bytes.len() as u64,
        });
    }

    let page_id = source_page_id.ok_or_else(|| {
        MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.invalidPageId",
            "sourcePageId or bytesBase64 is required",
        )
    })?;
    let path = state.resolve_page_path(session_id, page_id)?;
    let meta = fs::metadata(&path).map_err(|e| {
        MobileError::with_detail(
            MobileErrorCode::InternalError,
            "mobile.scan.ioError",
            e.to_string(),
        )
    })?;
    Ok(ScanStagedPageResult {
        page_id: page_id.to_string(),
        size_bytes: meta.len(),
    })
}

/// Saves a disk-backed scan session JPEG page directly via T6's file-path streaming helper.
pub fn save_scan_page_copy(
    state: &MobileScanState,
    bridge: &dyn NativeFileBridge,
    session_id: &str,
    page_id: &str,
    suggested_name: &str,
) -> MobileResult<ScanSaveCopyResult> {
    let name = sanitize_scan_file_name(suggested_name)?;
    let src_path = state.resolve_page_path(session_id, page_id)?;
    let picked = bridge
        .create_save_file(&name, "image/jpeg")
        .map_err(map_fs_error)?;
    let work_dir = state.temp_root.join("_work");
    write_new_uri_from_file(bridge, &picked.uri, &src_path, &work_dir).map_err(map_fs_error)?;
    let saved_name = if picked.name.trim().is_empty() {
        name
    } else {
        picked.name
    };
    Ok(ScanSaveCopyResult { name: saved_name })
}

/// Shares a disk-backed scan session JPEG page directly via T6's file-path share helper.
pub fn share_scan_page(
    state: &MobileScanState,
    bridge: &dyn NativeFileBridge,
    session_id: &str,
    page_id: &str,
    suggested_name: &str,
) -> MobileResult<()> {
    let name = sanitize_scan_file_name(suggested_name)?;
    let src_path = state.resolve_page_path(session_id, page_id)?;
    let dirs = bridge.native_dirs().map_err(|e| {
        MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.detail)
    })?;
    let share_dir = dirs
        .share_temp_dir
        .join(format!("scan-{}", Uuid::new_v4().simple()));
    fs::create_dir_all(&share_dir).map_err(|e| {
        MobileError::with_detail(
            MobileErrorCode::InternalError,
            "mobile.scan.ioError",
            e.to_string(),
        )
    })?;
    let share_path = share_dir.join(&name);
    if let Err(e) = fs::copy(&src_path, &share_path) {
        let _ = fs::remove_dir_all(&share_dir);
        return Err(MobileError::with_detail(
            MobileErrorCode::InternalError,
            "mobile.scan.ioError",
            e.to_string(),
        ));
    }
    let result = bridge
        .share_file_from_path(&share_path, &name, "image/jpeg")
        .map_err(map_fs_error);
    if result.is_err() {
        let _ = fs::remove_dir_all(&share_dir);
    }
    result
}

fn unique_zip_entry_name(raw: &str, taken: &mut HashSet<String>) -> MobileResult<String> {
    let base = sanitize_scan_file_name(raw)?;
    let mut candidate = base.clone();
    let mut n = 2u32;
    while taken.contains(&candidate.to_ascii_lowercase()) {
        candidate = match base.rfind('.') {
            Some(dot) if dot > 0 => format!("{} ({n}){}", &base[..dot], &base[dot..]),
            _ => format!("{base} ({n})"),
        };
        n += 1;
    }
    taken.insert(candidate.to_ascii_lowercase());
    Ok(candidate)
}

fn write_pages_zip_file(
    state: &MobileScanState,
    session_id: &str,
    entries: &[ScanZipPageEntry],
    dest_zip: &std::path::Path,
) -> MobileResult<()> {
    if entries.is_empty() {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.emptyZip",
            "at least one page entry is required",
        ));
    }
    let mut resolved = Vec::with_capacity(entries.len());
    let mut taken = HashSet::new();
    for entry in entries {
        let path = state.resolve_page_path(session_id, &entry.page_id)?;
        let name = unique_zip_entry_name(&entry.entry_name, &mut taken)?;
        resolved.push((path, name));
    }
    let file = fs::File::create(dest_zip).map_err(|e| {
        MobileError::with_detail(
            MobileErrorCode::InternalError,
            "mobile.scan.ioError",
            e.to_string(),
        )
    })?;
    let mut writer = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for (src_path, entry_name) in resolved {
        writer.start_file(&entry_name, options).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.scan.ioError",
                e.to_string(),
            )
        })?;
        let mut src = fs::File::open(&src_path).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.scan.ioError",
                e.to_string(),
            )
        })?;
        io::copy(&mut src, &mut writer).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.scan.ioError",
                e.to_string(),
            )
        })?;
    }
    writer.finish().map_err(|e| {
        MobileError::with_detail(
            MobileErrorCode::InternalError,
            "mobile.scan.ioError",
            e.to_string(),
        )
    })?;
    Ok(())
}

/// Streams disk-backed scan session pages into a ZIP archive on disk and saves or shares it via
/// T6's file-path helpers without loading all JPEGs, the ZIP, or base64 into memory at once.
pub fn export_scan_pages_zip(
    state: &MobileScanState,
    bridge: &dyn NativeFileBridge,
    session_id: &str,
    entries: &[ScanZipPageEntry],
    suggested_name: &str,
    mode: &str,
) -> MobileResult<ScanSaveCopyResult> {
    let zip_name = sanitize_scan_file_name(suggested_name)?;
    match mode {
        "save" => {
            if entries.is_empty() {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.scan.emptyZip",
                    "at least one page entry is required",
                ));
            }
            let picked = bridge
                .create_save_file(&zip_name, "application/zip")
                .map_err(map_fs_error)?;
            let work_dir = state.temp_root.join("_work");
            fs::create_dir_all(&work_dir).map_err(|e| {
                MobileError::with_detail(
                    MobileErrorCode::InternalError,
                    "mobile.scan.ioError",
                    e.to_string(),
                )
            })?;
            let zip_path = work_dir.join(format!("export-{}.zip", Uuid::new_v4().simple()));
            let write_res = write_pages_zip_file(state, session_id, entries, &zip_path)
                .and_then(|()| {
                    write_new_uri_from_file(bridge, &picked.uri, &zip_path, &work_dir)
                        .map_err(map_fs_error)
                });
            let _ = fs::remove_file(&zip_path);
            write_res?;
            let saved_name = if picked.name.trim().is_empty() {
                zip_name
            } else {
                picked.name
            };
            Ok(ScanSaveCopyResult { name: saved_name })
        }
        "share" => {
            let dirs = bridge.native_dirs().map_err(|e| {
                MobileError::with_detail(
                    MobileErrorCode::InternalError,
                    "mobile.fs.ioError",
                    e.detail,
                )
            })?;
            let share_dir = dirs
                .share_temp_dir
                .join(format!("scan-{}", Uuid::new_v4().simple()));
            fs::create_dir_all(&share_dir).map_err(|e| {
                MobileError::with_detail(
                    MobileErrorCode::InternalError,
                    "mobile.scan.ioError",
                    e.to_string(),
                )
            })?;
            let share_path = share_dir.join(&zip_name);
            let res = write_pages_zip_file(state, session_id, entries, &share_path).and_then(|()| {
                bridge
                    .share_file_from_path(&share_path, &zip_name, "application/zip")
                    .map_err(map_fs_error)
            });
            if res.is_err() {
                let _ = fs::remove_dir_all(&share_dir);
            }
            res?;
            Ok(ScanSaveCopyResult { name: zip_name })
        }
        _ => Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.scan.invalidMode",
            mode.to_string(),
        )),
    }
}

pub(in crate::commands::scan) async fn run_blocking<T, F>(op: F) -> MobileResult<T>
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
pub async fn mobile_scan_capability<R: Runtime>(
    app: AppHandle<R>,
) -> MobileResult<ScanCapability> {
    let scan_bridge = resolve_scan_bridge(&app);
    run_blocking(move || scan_bridge.check_capability().map_err(map_scan_error)).await
}

#[tauri::command]
pub async fn mobile_scan_launch<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, std::sync::Arc<MobileScanState>>,
    session_id: Option<String>,
) -> MobileResult<ScanLaunchResult> {
    let scan_bridge = resolve_scan_bridge(&app);
    let state = state.inner().clone();
    run_blocking(move || launch_scan_impl(state.as_ref(), scan_bridge.as_ref(), session_id.as_deref()))
        .await
}

#[tauri::command]
pub async fn mobile_scan_import_image(
    state: State<'_, std::sync::Arc<MobileScanState>>,
    session_id: Option<String>,
    bytes_base64: String,
    width: u32,
    height: u32,
    thumb_base64: String,
) -> MobileResult<ScanImportImageResult> {
    let state = state.inner().clone();
    run_blocking(move || {
        import_scan_image_impl(
            state.as_ref(),
            session_id.as_deref(),
            &bytes_base64,
            width,
            height,
            thumb_base64,
        )
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_read_page(
    state: State<'_, std::sync::Arc<MobileScanState>>,
    session_id: String,
    page_id: String,
) -> MobileResult<ScanPageBytesResult> {
    let state = state.inner().clone();
    run_blocking(move || read_scan_page_impl(state.as_ref(), &session_id, &page_id)).await
}

#[tauri::command]
pub async fn mobile_scan_recognize_page<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, std::sync::Arc<MobileScanState>>,
    session_id: String,
    page_id: String,
    preferred_langs: Option<Vec<String>>,
) -> MobileResult<ScanOcrResult> {
    let scan_bridge = resolve_scan_bridge(&app);
    let state = state.inner().clone();
    let langs = preferred_langs.unwrap_or_default();
    run_blocking(move || {
        recognize_scan_page_impl(
            state.as_ref(),
            scan_bridge.as_ref(),
            &session_id,
            &page_id,
            &langs,
        )
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_discard_session(
    state: State<'_, std::sync::Arc<MobileScanState>>,
    session_id: String,
) -> MobileResult<OkResult> {
    let state = state.inner().clone();
    run_blocking(move || {
        state.discard_session(&session_id)?;
        Ok(OkResult { ok: true })
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_save_copy<R: Runtime>(
    app: AppHandle<R>,
    suggested_name: String,
    mime: String,
    bytes_base64: String,
) -> MobileResult<ScanSaveCopyResult> {
    let bridge = resolve_file_bridge(&app);
    run_blocking(move || save_scan_result_copy(bridge.as_ref(), &suggested_name, &mime, &bytes_base64))
        .await
}

#[tauri::command]
pub async fn mobile_scan_share<R: Runtime>(
    app: AppHandle<R>,
    suggested_name: String,
    mime: String,
    bytes_base64: String,
) -> MobileResult<OkResult> {
    let bridge = resolve_file_bridge(&app);
    run_blocking(move || {
        share_scan_result(bridge.as_ref(), &suggested_name, &mime, &bytes_base64)?;
        Ok(OkResult { ok: true })
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_stage_jpeg_output(
    state: State<'_, std::sync::Arc<MobileScanState>>,
    session_id: String,
    source_page_id: Option<String>,
    bytes_base64: Option<String>,
) -> MobileResult<ScanStagedPageResult> {
    let state = state.inner().clone();
    run_blocking(move || {
        stage_scan_jpeg_output_impl(
            state.as_ref(),
            &session_id,
            source_page_id.as_deref(),
            bytes_base64.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_save_page_copy<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, std::sync::Arc<MobileScanState>>,
    session_id: String,
    page_id: String,
    suggested_name: String,
) -> MobileResult<ScanSaveCopyResult> {
    let bridge = resolve_file_bridge(&app);
    let state = state.inner().clone();
    run_blocking(move || {
        save_scan_page_copy(
            state.as_ref(),
            bridge.as_ref(),
            &session_id,
            &page_id,
            &suggested_name,
        )
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_share_page<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, std::sync::Arc<MobileScanState>>,
    session_id: String,
    page_id: String,
    suggested_name: String,
) -> MobileResult<OkResult> {
    let bridge = resolve_file_bridge(&app);
    let state = state.inner().clone();
    run_blocking(move || {
        share_scan_page(
            state.as_ref(),
            bridge.as_ref(),
            &session_id,
            &page_id,
            &suggested_name,
        )?;
        Ok(OkResult { ok: true })
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_export_pages_zip<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, std::sync::Arc<MobileScanState>>,
    session_id: String,
    entries: Vec<ScanZipPageEntry>,
    suggested_name: String,
    mode: String,
) -> MobileResult<ScanSaveCopyResult> {
    let bridge = resolve_file_bridge(&app);
    let state = state.inner().clone();
    run_blocking(move || {
        export_scan_pages_zip(
            state.as_ref(),
            bridge.as_ref(),
            &session_id,
            &entries,
            &suggested_name,
            &mode,
        )
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::MobileFileService;
    use std::sync::Arc;
    use tauri_plugin_ieum_mobile::fs::{HostFileBridge, MockPickedDoc};
    use tauri_plugin_ieum_mobile::scan::{HostScanBridge, MockScannedPage, NativeOcrBox};

    #[test]
    fn launch_read_ocr_append_and_discard_lifecycle() {
        let tmp = tempfile::tempdir().unwrap();
        let state = MobileScanState::new(tmp.path().join("ieum-tmp/scan"));
        let scan_bridge = HostScanBridge::new();
        scan_bridge.push_scanner_result(Ok(vec![MockScannedPage {
            bytes: vec![0xFF, 0xD8, 0x01, 0xD9],
            width: 1000,
            height: 1400,
            thumb_base64: "AQID".into(),
        }]));
        scan_bridge.push_scanner_result(Ok(vec![MockScannedPage {
            bytes: vec![0xFF, 0xD8, 0x02, 0xD9],
            width: 1000,
            height: 1400,
            thumb_base64: "BAUG".into(),
        }]));
        scan_bridge.push_ocr_result(Ok(vec![NativeOcrLine {
            text: "스캔 테스트".into(),
            box_rect: NativeOcrBox {
                x0: 0.1,
                y0: 0.7,
                x1: 0.6,
                y1: 0.8,
            },
            confidence: Some(0.97),
        }]));

        let first = launch_scan_impl(&state, &scan_bridge, None).unwrap();
        assert_eq!(first.pages.len(), 1);
        assert_eq!(first.pages[0].page_id, "page-001.jpg");

        let second = launch_scan_impl(&state, &scan_bridge, Some(&first.session_id)).unwrap();
        assert_eq!(second.session_id, first.session_id);
        assert_eq!(second.pages[0].page_id, "page-002.jpg");

        let read = read_scan_page_impl(&state, &first.session_id, "page-001.jpg").unwrap();
        assert_eq!(B64.decode(read.bytes_base64).unwrap(), vec![0xFF, 0xD8, 0x01, 0xD9]);

        let ocr = recognize_scan_page_impl(
            &state,
            &scan_bridge,
            &first.session_id,
            "page-001.jpg",
            &["ko-KR".into(), "en-US".into()],
        )
        .unwrap();
        assert_eq!(ocr.lines.len(), 1);
        assert_eq!(ocr.lines[0].text, "스캔 테스트");
        let calls = scan_bridge.recorded_ocr_calls();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].1, vec!["ko-KR".to_string(), "en-US".to_string()]);

        let session_dir = tmp.path().join("ieum-tmp/scan").join(&first.session_id);
        assert!(session_dir.exists());

        state.discard_session(&first.session_id).unwrap();
        assert!(!session_dir.exists());
        assert!(read_scan_page_impl(&state, &first.session_id, "page-001.jpg").is_err());
    }

    #[test]
    fn path_traversal_in_session_or_page_id_is_rejected() {
        let tmp = tempfile::tempdir().unwrap();
        let state = MobileScanState::new(tmp.path().join("ieum-tmp/scan"));
        let imported = import_scan_image_impl(
            &state,
            None,
            &B64.encode(b"\xFF\xD8\xFF\xD9"),
            800,
            1000,
            "AA==".into(),
        )
        .unwrap();

        for bad_page in ["../secret.txt", "a/b.jpg", "a\\b.jpg", "..", ""] {
            let err = read_scan_page_impl(&state, &imported.session_id, bad_page).unwrap_err();
            assert_eq!(err.code, MobileErrorCode::InvalidArgument, "page {bad_page:?}");
        }
        for bad_session in ["../escape", "a/b", "", "missing-session"] {
            let err = read_scan_page_impl(&state, bad_session, "page-001.jpg").unwrap_err();
            assert_eq!(err.code, MobileErrorCode::InvalidArgument, "session {bad_session:?}");
        }
    }

    #[test]
    fn cancelled_new_scan_cleans_up_empty_session_dir() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("ieum-tmp/scan");
        let state = MobileScanState::new(root.clone());
        let scan_bridge = HostScanBridge::new();
        scan_bridge.push_scanner_result(Err(NativeScanError::new(
            NativeScanErrorKind::UserCancelled,
            "cancelled",
        )));

        let err = launch_scan_impl(&state, &scan_bridge, None).unwrap_err();
        assert_eq!(err.code, MobileErrorCode::UserCancelled);
        assert_eq!(err.message_key, "mobile.scan.cancelled");
        let entries: Vec<_> = fs::read_dir(&root).unwrap().collect();
        assert!(entries.is_empty());
    }

    #[test]
    fn allowed_mimes_and_session_isolation_are_enforced() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = Arc::new(HostFileBridge::new());
        let svc = MobileFileService::new(tmp.path().to_path_buf(), bridge.clone()).unwrap();
        bridge.set_next_pick_open(MockPickedDoc {
            uri: "content://docs/open.pdf".into(),
            name: "open.pdf".into(),
            bytes: b"%PDF-open".to_vec(),
            writable: true,
            ephemeral: false,
        });
        let open = svc.pick_open_file(&["pdf".into()]).unwrap();
        let recents_before = svc.list_recent_docs().unwrap();
        let recovery_before = svc.recovery_list().unwrap();

        for mime in SCAN_ALLOWED_MIMES {
            let saved =
                save_scan_result_copy(bridge.as_ref(), "scan.out", mime, &B64.encode(b"data"))
                    .unwrap();
            assert_eq!(saved.name, "scan.out");
            share_scan_result(bridge.as_ref(), "scan.out", mime, &B64.encode(b"data")).unwrap();
        }

        for bad_mime in ["text/html", "application/x-hwp", "image/png", ""] {
            let err =
                save_scan_result_copy(bridge.as_ref(), "x.bin", bad_mime, &B64.encode(b"data"))
                    .unwrap_err();
            assert_eq!(err.code, MobileErrorCode::InvalidArgument, "mime {bad_mime:?}");
            assert_eq!(err.message_key, "mobile.scan.mimeNotAllowed");
        }

        // Active document, recents, and recovery remain untouched.
        let read = svc.read_file_bytes(&open.session_id).unwrap();
        assert_eq!(B64.decode(read.bytes_base64).unwrap(), b"%PDF-open".to_vec());
        assert_eq!(svc.list_recent_docs().unwrap().len(), recents_before.len());
        assert_eq!(svc.recovery_list().unwrap().len(), recovery_before.len());
    }

    #[test]
    fn startup_clears_stale_scan_temp_directory() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("ieum-tmp/scan");
        let stale_session = root.join("stale-session-123");
        fs::create_dir_all(&stale_session).unwrap();
        fs::write(stale_session.join("page-001.jpg"), b"\xFF\xD8\xFF\xD9").unwrap();
        fs::write(root.join("stray.tmp"), b"leftover").unwrap();
        assert!(stale_session.exists());

        let _state = MobileScanState::new(root.clone());

        assert!(!stale_session.exists());
        assert!(!root.exists());
    }

    struct DiscardThenRecreateBridge {
        state: Arc<MobileScanState>,
        session_id: String,
    }

    impl NativeScanBridge for DiscardThenRecreateBridge {
        fn check_capability(&self) -> Result<ScanCapability, NativeScanError> {
            unreachable!()
        }

        fn launch_scanner(
            &self,
            dest_dir: &std::path::Path,
            start_index: u32,
        ) -> Result<Vec<ScannedPageFile>, NativeScanError> {
            // Simulate ScanFlow closing while continue-scan is active.
            self.state.discard_session(&self.session_id).unwrap();
            assert!(!dest_dir.exists());
            // Simulate Kotlin/Swift recreating destDir and writing a scanned page after discard.
            fs::create_dir_all(dest_dir).unwrap();
            let file_name = format!("page-{start_index:03}.jpg");
            fs::write(dest_dir.join(&file_name), b"\xFF\xD8\x09\xD9").unwrap();
            Ok(vec![ScannedPageFile {
                file_name,
                width: 1000,
                height: 1400,
                thumb_base64: "AQ==".into(),
            }])
        }

        fn recognize_text(
            &self,
            _image_path: &std::path::Path,
            _preferred_langs: &[String],
        ) -> Result<Vec<NativeOcrLine>, NativeScanError> {
            unreachable!()
        }

        fn launch_book_camera(
            &self,
            _request: &tauri_plugin_ieum_mobile::scan::BookCameraLaunchRequest,
        ) -> Result<tauri_plugin_ieum_mobile::scan::BookCameraLaunchOutcome, NativeScanError> {
            unreachable!()
        }
    }

    #[test]
    fn continue_scan_discarded_mid_flight_removes_recreated_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("ieum-tmp/scan");
        let state = Arc::new(MobileScanState::new(root.clone()));
        let host_bridge = HostScanBridge::new();
        host_bridge.push_scanner_result(Ok(vec![MockScannedPage {
            bytes: vec![0xFF, 0xD8, 0x01, 0xD9],
            width: 1000,
            height: 1400,
            thumb_base64: "AQID".into(),
        }]));

        let first = launch_scan_impl(state.as_ref(), &host_bridge, None).unwrap();
        let session_dir = root.join(&first.session_id);
        assert!(session_dir.exists());

        let race_bridge = DiscardThenRecreateBridge {
            state: state.clone(),
            session_id: first.session_id.clone(),
        };
        let err = launch_scan_impl(state.as_ref(), &race_bridge, Some(&first.session_id))
            .unwrap_err();
        assert_eq!(err.code, MobileErrorCode::UserCancelled);
        assert!(!session_dir.exists(), "recreated session dir must be removed");

        // Even if a folder is later recreated under a previously discarded session id,
        // a follow-up discard_session removes it from disk too.
        fs::create_dir_all(&session_dir).unwrap();
        fs::write(session_dir.join("page-003.jpg"), b"\xFF\xD8\xFF\xD9").unwrap();
        state.discard_session(&first.session_id).unwrap();
        assert!(!session_dir.exists());
    }

    #[test]
    fn disk_staged_jpeg_page_save_share_and_streaming_zip_export() {
        use std::io::Read;

        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("ieum-tmp/scan");
        let state = MobileScanState::new(root.clone());
        let file_bridge = HostFileBridge::new();
        let scan_bridge = HostScanBridge::new();
        let page1_bytes = vec![0xFF, 0xD8, 0x11, 0x22, 0xFF, 0xD9];
        let page2_rotated_bytes = vec![0xFF, 0xD8, 0x33, 0x44, 0x55, 0xFF, 0xD9];
        scan_bridge.push_scanner_result(Ok(vec![MockScannedPage {
            bytes: page1_bytes.clone(),
            width: 1000,
            height: 1400,
            thumb_base64: "AQ==".into(),
        }]));

        let launched = launch_scan_impl(&state, &scan_bridge, None).unwrap();

        // Unrotated page stays in place with zero copy.
        let staged1 = stage_scan_jpeg_output_impl(
            &state,
            &launched.session_id,
            Some("page-001.jpg"),
            None,
        )
        .unwrap();
        assert_eq!(staged1.page_id, "page-001.jpg");
        assert_eq!(staged1.size_bytes, page1_bytes.len() as u64);

        // Rotated page is written once into the session folder.
        let staged2 = stage_scan_jpeg_output_impl(
            &state,
            &launched.session_id,
            None,
            Some(&B64.encode(&page2_rotated_bytes)),
        )
        .unwrap();
        assert_eq!(staged2.size_bytes, page2_rotated_bytes.len() as u64);

        // Individual save & share stream from disk.
        let saved_page = save_scan_page_copy(
            &state,
            &file_bridge,
            &launched.session_id,
            &staged1.page_id,
            "receipt-01.jpg",
        )
        .unwrap();
        assert_eq!(saved_page.name, "receipt-01.jpg");
        share_scan_page(
            &state,
            &file_bridge,
            &launched.session_id,
            &staged2.page_id,
            "receipt-02.jpg",
        )
        .unwrap();
        let shared_single = file_bridge.last_shared_meta().unwrap();
        assert_eq!(shared_single.0, "receipt-02.jpg");
        assert_eq!(shared_single.1, "image/jpeg");
        assert_eq!(shared_single.2, page2_rotated_bytes);

        // Streaming ZIP export for both save and share.
        let entries = vec![
            ScanZipPageEntry {
                page_id: staged1.page_id.clone(),
                entry_name: "receipt-01.jpg".into(),
            },
            ScanZipPageEntry {
                page_id: staged2.page_id.clone(),
                entry_name: "receipt-02.jpg".into(),
            },
        ];
        let saved_zip = export_scan_pages_zip(
            &state,
            &file_bridge,
            &launched.session_id,
            &entries,
            "receipt.zip",
            "save",
        )
        .unwrap();
        assert_eq!(saved_zip.name, "receipt.zip");
        // Temp export zip in _work must be deleted after save.
        let work_files: Vec<_> = fs::read_dir(root.join("_work")).unwrap().collect();
        assert!(work_files.is_empty());

        export_scan_pages_zip(
            &state,
            &file_bridge,
            &launched.session_id,
            &entries,
            "receipt.zip",
            "share",
        )
        .unwrap();
        let shared_zip = file_bridge.last_shared_meta().unwrap();
        assert_eq!(shared_zip.0, "receipt.zip");
        assert_eq!(shared_zip.1, "application/zip");
        let mut archive = zip::ZipArchive::new(io::Cursor::new(&shared_zip.2)).unwrap();
        assert_eq!(archive.len(), 2);
        let mut got1 = Vec::new();
        archive.by_name("receipt-01.jpg").unwrap().read_to_end(&mut got1).unwrap();
        assert_eq!(got1, page1_bytes);
        let mut got2 = Vec::new();
        archive.by_name("receipt-02.jpg").unwrap().read_to_end(&mut got2).unwrap();
        assert_eq!(got2, page2_rotated_bytes);
    }
}
