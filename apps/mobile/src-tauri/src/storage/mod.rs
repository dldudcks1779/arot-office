pub mod backup;
pub mod home;
pub mod prefs;
pub mod print;
pub mod received;
pub mod recent;
pub mod recovery;
pub mod session;
pub mod thumbnails;

pub use backup::{HwpBackupEntry, HwpBackupStore, MAX_HWP_BACKUPS};
pub use prefs::{MobileAppPrefs, MobileAppPrefsPatch, MobileHomePrefsPatch, PrefsStore};
pub use print::{PdfStageTarget, PrintSessionContext, PrintStagingService};
pub use recent::{RecentDocEntry, RecentStore};
pub use recovery::{RecoveryEntry, RecoveryStore};
pub use session::{MobileDocFormat, MobileDocSession, persistent_doc_key, untitled_doc_key};
pub use thumbnails::{ThumbnailCache, ThumbnailPayload};

use crate::ai::chats::MobileAiChatStore;
use crate::commands::readers::store::ReaderStore;
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::hwp::{
    HwpBaseline, HwpFixPayload, HwpPassword, HwpPasswordError, HwpPasswordKind, TabSpot,
    apply_hwp_save_fixes, hwp_password_kind, lock_hwp, unlock_hwp, extract_hwp_baseline, find_new_tabs,
    inspect_hwp_container, prepare_hwp_for_open, validate_hwp_magic,
};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, VecDeque};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri_plugin_ieum_mobile::fs::{
    FolderGrantState, NativeFileBridge, NativeFsError, NativeFsErrorKind, PickedFile,
    WRITE_WORK_RELATIVE_DIR, write_new_uri_from_file, write_uri_from_file,
};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MobileShareMode {
    Edited,
    Original,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RestoreTarget {
    InPlace,
    SaveAs,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFileBytesResult {
    pub bytes_base64: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tracking_dropped: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub encrypted: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub distribution: Option<bool>,
}

/// First-step probe for opening Markdown/plain-text documents without an arbitrary size cap.
/// Small files (`<= inline_max_bytes`) return all bytes inline; larger files stage to cache once
/// and return only the initial prefix for encoding detection so the UI can read byte ranges on demand.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextProbeResult {
    pub total_bytes: u64,
    pub inline: bool,
    pub bytes_base64: String,
}

/// One byte slice read from a large staged or local text document.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextRangeResult {
    pub offset: u64,
    pub total_bytes: u64,
    pub bytes_base64: String,
}

const TEXT_CHUNKS_RELATIVE_DIR: &str = "ieum-tmp/text-chunks";
const TEXT_PROBE_PREFIX_BYTES: usize = 64 * 1024;
const TEXT_RANGE_MAX_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveFileBytesResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub backup_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tails_lost: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memos_lost: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreBackupResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session: Option<MobileDocSession>,
}

fn password_unsupported() -> MobileError {
    MobileError::with_detail(
        MobileErrorCode::PasswordProtected,
        "mobile.hwp.passwordUnsupported",
        "this kind of HWP protection cannot be opened here",
    )
}

/// Locks the bytes about to be written with the password the document was opened with.
/// Nothing is written when that fails: a plain copy of a protected document must not land.
fn relock_hwp(bytes: &[u8], format: MobileDocFormat, password: &HwpPassword) -> MobileResult<Vec<u8>> {
    lock_hwp(bytes, format, password).map_err(|_| {
        MobileError::with_detail(
            MobileErrorCode::PasswordProtected,
            "mobile.hwp.relockFailed",
            "could not lock the document with its password again",
        )
    })
}

/// A received file's copy in the app cache.
#[derive(Debug, Clone)]
pub(crate) enum LocalSource {
    CacheFile(PathBuf),
}

impl LocalSource {
    pub(crate) fn read(&self) -> MobileResult<Vec<u8>> {
        match self {
            Self::CacheFile(path) => std::fs::read(path).map_err(|e| {
                MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.to_string())
            }),
        }
    }

    /// Reads the source only if its byte length is at most `max_bytes`, avoiding unbounded RAM spikes.
    pub(crate) fn read_bounded(&self, max_bytes: usize) -> MobileResult<Vec<u8>> {
        match self {
            Self::CacheFile(path) => {
                let meta = std::fs::metadata(path).map_err(|e| {
                    MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.to_string())
                })?;
                if meta.len() > max_bytes as u64 {
                    return Err(MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.print.tooLarge",
                        format!("file exceeds the {max_bytes}-byte limit"),
                    ));
                }
                let mut file = std::fs::File::open(path).map_err(|e| {
                    MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.to_string())
                })?;
                let mut out = Vec::with_capacity((meta.len() as usize).min(max_bytes));
                std::io::Read::read_to_end(&mut std::io::Read::take(&mut file, (max_bytes as u64).saturating_add(1)), &mut out)
                    .map_err(|e| {
                        MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.to_string())
                    })?;
                if out.len() > max_bytes {
                    return Err(MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.print.tooLarge",
                        format!("file exceeds the {max_bytes}-byte limit"),
                    ));
                }
                Ok(out)
            }
        }
    }
}

/// A single received document parked by `mobile_home_take_incoming` for the pending-open path.
#[derive(Debug, Clone)]
struct DeferredDoc {
    name: String,
    path: PathBuf,
}

#[derive(Debug, Clone)]
struct ActiveSession {
    session: MobileDocSession,
    uri: Option<String>,
    local: Option<LocalSource>,
    encrypted: bool,
    distribution: bool,
    /// True for password-protected PDF/Excel/OOXML sessions that must not print, export PDF, or cache thumbnails.
    content_protected: bool,
    hwp_baseline: Option<HwpBaseline>,
    /// The password a protected HWP/HWPX document was opened with: saves and edited shares are
    /// locked with it again. Wiped when the session goes away.
    hwp_password: Option<HwpPassword>,
    /// Session-scoped cache copy staged once for byte-range reads of large text files.
    staged_text_path: Option<PathBuf>,
}

/// Active and staged-pending sessions. Opening a second document while one is active stages the
/// new session in `pending` so saving or cancelling the previous document never loses its slot
/// before the frontend confirms the switch.
#[derive(Debug, Default)]
struct SessionSlots {
    active: Option<ActiveSession>,
    pending: Option<ActiveSession>,
}

impl SessionSlots {
    fn find(&self, session_id: &str) -> Option<&ActiveSession> {
        if let Some(p) = self.pending.as_ref()
            && p.session.session_id == session_id
        {
            return Some(p);
        }
        self.active
            .as_ref()
            .filter(|a| a.session.session_id == session_id)
    }

    fn find_mut(&mut self, session_id: &str) -> Option<&mut ActiveSession> {
        if self
            .pending
            .as_ref()
            .is_some_and(|p| p.session.session_id == session_id)
        {
            return self.pending.as_mut();
        }
        self.active
            .as_mut()
            .filter(|a| a.session.session_id == session_id)
    }

    fn stage(&mut self, next: ActiveSession) -> Option<PathBuf> {
        if self.active.is_none() {
            self.active = Some(next);
            None
        } else {
            self.pending.replace(next).and_then(|old| old.staged_text_path)
        }
    }

    fn commit(&mut self, session_id: &str) -> Option<PathBuf> {
        if self
            .pending
            .as_ref()
            .is_some_and(|p| p.session.session_id == session_id)
        {
            let next = self.pending.take();
            return self.active.replace(next.unwrap()).and_then(|old| old.staged_text_path);
        }
        None
    }

    fn discard(&mut self, session_id: &str) -> Option<PathBuf> {
        if self
            .pending
            .as_ref()
            .is_some_and(|p| p.session.session_id == session_id)
        {
            self.pending.take().and_then(|old| old.staged_text_path)
        } else if self
            .active
            .as_ref()
            .is_some_and(|a| a.session.session_id == session_id)
        {
            self.active.take().and_then(|old| old.staged_text_path)
        } else {
            None
        }
    }
}

fn local_path_from_uri(uri: &str) -> Option<PathBuf> {
    if let Some(rest) = uri.strip_prefix("file://") {
        // On Windows file:///C:/... has a leading slash before drive letter.
        #[cfg(windows)]
        let trimmed = rest.strip_prefix('/').filter(|s| s.as_bytes().get(1) == Some(&b':')).unwrap_or(rest);
        #[cfg(not(windows))]
        let trimmed = rest;
        return Some(PathBuf::from(trimmed));
    }
    if uri.contains("://") {
        return None;
    }
    Some(PathBuf::from(uri))
}

fn is_same_document_target(prev: &ActiveSession, picked: &PickedFile) -> bool {
    if !picked.ephemeral && persistent_doc_key(&picked.uri) == prev.session.doc_key {
        return true;
    }
    let Some(prev_uri) = prev.uri.as_deref() else {
        return false;
    };
    if prev_uri == picked.uri {
        return true;
    }
    if let (Some(a), Some(b)) = (local_path_from_uri(prev_uri), local_path_from_uri(&picked.uri))
        && let (Ok(ca), Ok(cb)) = (std::fs::canonicalize(&a), std::fs::canonicalize(&b))
    {
        return ca == cb;
    }
    false
}

fn io_error(e: std::io::Error) -> MobileError {
    MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.to_string())
}

pub(crate) fn map_fs_error(err: NativeFsError) -> MobileError {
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

/// Coordinates single active document session, OS file bridge, HWP container fixes, backups, recovery, and prefs.
pub struct MobileFileService {
    bridge: Arc<dyn NativeFileBridge>,
    recent: RecentStore,
    received: received::ReceivedStore,
    recovery: RecoveryStore,
    backups: HwpBackupStore,
    prefs: PrefsStore,
    readers: Arc<ReaderStore>,
    chats: Arc<MobileAiChatStore>,
    sessions: Mutex<SessionSlots>,
    backed_up_keys: Mutex<BTreeSet<String>>,
    fail_backup_for_test: AtomicBool,
    /// Formats the WebView can open; `None` until the first `set_openable_formats` call (accept all).
    openable: Mutex<Option<Vec<MobileDocFormat>>>,
    folders: home::FolderStore,
    favorites: home::FavoriteStore,
    deferred_docs: Mutex<VecDeque<DeferredDoc>>,
    print_staging: PrintStagingService,
}

impl MobileFileService {
    pub fn new(app_data_dir: PathBuf, bridge: Arc<dyn NativeFileBridge>) -> MobileResult<Self> {
        std::fs::create_dir_all(&app_data_dir).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.storage.initFailed", e.to_string())
        })?;
        let readers = Arc::new(ReaderStore::new(&app_data_dir));
        let chats = Arc::new(MobileAiChatStore::new(&app_data_dir, Some(bridge.as_ref())));
        let print_staging = PrintStagingService::new();
        if let Ok(dirs) = bridge.native_dirs() {
            print_staging.cleanup_stale_print_dir(&dirs.cache_dir);
            ThumbnailCache::cleanup_stale_temp_files(&dirs.cache_dir);
            let _ = std::fs::remove_dir_all(dirs.cache_dir.join(TEXT_CHUNKS_RELATIVE_DIR));
        }
        Ok(Self {
            bridge,
            recent: RecentStore::new(app_data_dir.clone()),
            received: received::ReceivedStore::new(app_data_dir.clone()),
            recovery: RecoveryStore::new(app_data_dir.clone()),
            backups: HwpBackupStore::new(app_data_dir.clone()),
            prefs: PrefsStore::new(app_data_dir.clone()),
            readers,
            chats,
            folders: home::FolderStore::new(&app_data_dir),
            favorites: home::FavoriteStore::new(&app_data_dir),
            sessions: Mutex::new(SessionSlots::default()),
            backed_up_keys: Mutex::new(BTreeSet::new()),
            fail_backup_for_test: AtomicBool::new(false),
            openable: Mutex::new(None),
            deferred_docs: Mutex::new(VecDeque::new()),
            print_staging,
        })
    }

    pub fn reader_store(&self) -> Arc<ReaderStore> {
        self.readers.clone()
    }

    pub fn chat_store(&self) -> Arc<MobileAiChatStore> {
        self.chats.clone()
    }

    /// Promotes a staged pending session to active once the WebView has committed the switch.
    pub fn commit_session(&self, session_id: &str) {
        if let Some(old_path) = self.sessions.lock().unwrap().commit(session_id) {
            let _ = std::fs::remove_file(old_path);
        }
    }

    /// Discards a cancelled pending session or a closed active session without touching the other.
    pub fn discard_session(&self, session_id: &str) {
        if let Some(old_path) = self.sessions.lock().unwrap().discard(session_id) {
            let _ = std::fs::remove_file(old_path);
        }
    }

    pub fn set_fail_backup_for_test(&self, fail: bool) {
        self.fail_backup_for_test.store(fail, Ordering::SeqCst);
    }

    /// Replaces the openable-format gate. Each ext maps through `from_known_name("x.<ext>")`.
    pub fn set_openable_formats(&self, exts: &[String]) {
        let mut formats: Vec<MobileDocFormat> = Vec::new();
        for ext in exts {
            if let Some(format) = MobileDocFormat::from_known_name(&format!("x.{ext}"))
                && !formats.contains(&format)
            {
                formats.push(format);
            }
        }
        *self.openable.lock().unwrap() = Some(formats);
    }

    fn ensure_openable_name(&self, name: &str) -> MobileResult<MobileDocFormat> {
        if name.rsplit_once('.').is_some_and(|(_, ext)| ext.eq_ignore_ascii_case("doc")) {
            return Err(MobileError::new(MobileErrorCode::InvalidArgument, "mobile.format.legacyDoc"));
        }
        let guard = self.openable.lock().unwrap();
        let known = MobileDocFormat::from_known_name(name);
        let Some(formats) = guard.as_ref() else {
            return Ok(known.unwrap_or(MobileDocFormat::Md));
        };
        if let Some(format) = known
            && formats.contains(&format)
        {
            return Ok(format);
        }
        let ext = name
            .rsplit_once('.')
            .map(|(_, ext)| ext.to_ascii_lowercase())
            .filter(|ext| !ext.is_empty())
            .unwrap_or_else(|| known.map(|f| f.ext().to_string()).unwrap_or_default());
        Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.format.notOpenable",
            ext,
        ))
    }

    /// The open gate for files the user opens (picker, recent list, other apps). It runs before
    /// activate_picked touches recent docs or the active session; saving under a new name does not
    /// pass through it, so a save-as keeps working as before.
    fn ensure_openable_picked(&self, picked: &PickedFile) -> MobileResult<()> {
        self.ensure_openable_name(&picked.name).map(|_| ())
    }

    fn activate_picked(&self, picked: PickedFile, register_recent: bool) -> MobileResult<MobileDocSession> {
        self.activate_picked_in(picked, register_recent, None)
    }

    fn build_picked_session(
        &self,
        picked: PickedFile,
        register_recent: bool,
        folder_id: Option<&str>,
    ) -> MobileResult<ActiveSession> {
        let format = MobileDocFormat::from_name(&picked.name);
        let doc_key = if picked.ephemeral {
            untitled_doc_key()
        } else {
            persistent_doc_key(&picked.uri)
        };
        let session = MobileDocSession {
            session_id: Uuid::new_v4().to_string(),
            doc_key: doc_key.clone(),
            name: picked.name.clone(),
            ext: format.ext().to_string(),
            format,
            writable: picked.writable && !picked.ephemeral,
            ephemeral: picked.ephemeral,
            uri_hint: Some(picked.name.clone()),
        };
        if register_recent && !picked.ephemeral {
            self.recent
                .upsert_in_folder(&doc_key, &picked.uri, &picked.name, format, folder_id)?;
        }
        Ok(ActiveSession {
            session,
            uri: Some(picked.uri),
            local: None,
            encrypted: false,
            distribution: false,
            content_protected: false,
            hwp_baseline: None,
            hwp_password: None,
            staged_text_path: None,
        })
    }

    fn activate_picked_in(
        &self,
        picked: PickedFile,
        register_recent: bool,
        folder_id: Option<&str>,
    ) -> MobileResult<MobileDocSession> {
        let entry = self.build_picked_session(picked, register_recent, folder_id)?;
        let session = entry.session.clone();
        if let Some(old_path) = self.sessions.lock().unwrap().stage(entry) {
            let _ = std::fs::remove_file(old_path);
        }
        Ok(session)
    }

    /// Replaces the slot that `prev_session_id` occupied (active or pending) after Save As so an
    /// active untitled document saved during an unsaved-switch prompt preserves the pending switch.
    fn replace_saved_as_slot(
        &self,
        prev_session_id: Option<&str>,
        picked: PickedFile,
    ) -> MobileResult<MobileDocSession> {
        let entry = self.build_picked_session(picked, true, None)?;
        let session = entry.session.clone();
        let mut guard = self.sessions.lock().unwrap();
        if let Some(prev_id) = prev_session_id {
            if guard
                .pending
                .as_ref()
                .is_some_and(|p| p.session.session_id == prev_id)
            {
                guard.pending = Some(entry);
            } else {
                guard.active = Some(entry);
            }
        } else {
            guard.active = Some(entry);
        }
        Ok(session)
    }

    pub fn create_untitled_session(&self, format: MobileDocFormat) -> MobileResult<MobileDocSession> {
        let name = format!("Untitled.{}", format.ext());
        let session = MobileDocSession {
            session_id: Uuid::new_v4().to_string(),
            doc_key: untitled_doc_key(),
            name,
            ext: format.ext().to_string(),
            format,
            writable: false,
            ephemeral: false,
            uri_hint: None,
        };
        let old_path = self.sessions.lock().unwrap().stage(ActiveSession {
            session: session.clone(),
            uri: None,
            local: None,
            encrypted: false,
            distribution: false,
            content_protected: false,
            hwp_baseline: None,
            hwp_password: None,
            staged_text_path: None,
        });
        if let Some(path) = old_path {
            let _ = std::fs::remove_file(path);
        }
        Ok(session)
    }

    pub fn pick_open_file(&self, exts: &[String]) -> MobileResult<MobileDocSession> {
        let picked = self.bridge.pick_open_file(exts).map_err(map_fs_error)?;
        self.ensure_openable_picked(&picked)?;
        self.activate_picked(picked, true)
    }

    pub fn open_recent_doc(&self, id: &str) -> MobileResult<MobileDocSession> {
        let Some(row) = self.recent.row(id)? else {
            return Err(MobileError::with_detail(
                MobileErrorCode::PermissionDenied,
                "mobile.recent.notFound",
                "recent document entry missing",
            ));
        };
        self.open_document_uri(&row.uri, row.folder_id.as_deref())
    }

    /// The kept copy a `ieum-received:` URI points at; a copy that is gone reads as a lost grant.
    pub(crate) fn received_copy(&self, uri: &str) -> MobileResult<Option<received::ReceivedCopy>> {
        let Some(id) = received::received_id(uri) else {
            return Ok(None);
        };
        self.received.get(id).map(Some).ok_or_else(|| {
            MobileError::with_detail(
                MobileErrorCode::PermissionDenied,
                "mobile.recent.notFound",
                "the kept copy of a received document is gone",
            )
        })
    }

    /// Keeps a copy of a document another app handed over, puts it at the top of the recent list,
    /// and opens that copy as a received document (read-only original: saving asks where).
    pub(crate) fn open_received(&self, name: &str, bytes: &[u8]) -> MobileResult<MobileDocSession> {
        self.ensure_openable_name(name)?;
        let copy = self.received.keep(name, bytes)?;
        self.open_received_copy(copy)
    }

    fn open_received_copy(&self, copy: received::ReceivedCopy) -> MobileResult<MobileDocSession> {
        let format = self.ensure_openable_name(&copy.name)?;
        let uri = received::received_uri(&copy.id);
        let doc_key = persistent_doc_key(&uri);
        self.recent.upsert(&doc_key, &uri, &copy.name, format)?;
        self.prune_received();
        let session = MobileDocSession {
            session_id: Uuid::new_v4().to_string(),
            doc_key,
            name: copy.name.clone(),
            ext: format.ext().to_string(),
            format,
            writable: false,
            ephemeral: true,
            uri_hint: Some(copy.name.clone()),
        };
        let old_path = self.sessions.lock().unwrap().stage(ActiveSession {
            session: session.clone(),
            uri: None,
            local: Some(LocalSource::CacheFile(copy.path)),
            encrypted: false,
            distribution: false,
            content_protected: false,
            hwp_baseline: None,
            hwp_password: None,
            staged_text_path: None,
        });
        if let Some(path) = old_path {
            let _ = std::fs::remove_file(path);
        }
        Ok(session)
    }

    /// Removes kept copies of received documents that no recent or favorite row points at.
    pub(crate) fn prune_received(&self) -> u64 {
        let mut used = BTreeSet::new();
        if let Ok(rows) = self.recent.rows() {
            used.extend(rows.into_iter().filter_map(|r| received::received_id(&r.uri).map(str::to_string)));
        }
        if let Ok(favs) = self.favorites.load() {
            used.extend(
                favs.favorites
                    .into_iter()
                    .filter_map(|f| received::received_id(&f.uri).map(str::to_string)),
            );
        }
        self.received.retain(|id| used.contains(id))
    }

    pub(crate) fn received_store(&self) -> &received::ReceivedStore {
        &self.received
    }

    /// Reopens a document through a grant the app holds (its own, or the linked folder's when
    /// `folder_id` is set), applies the open gate, persists refreshed stale bookmarks, and puts
    /// it at the top of the recent list.
    pub(crate) fn open_document_uri(&self, uri: &str, folder_id: Option<&str>) -> MobileResult<MobileDocSession> {
        if let Some(copy) = self.received_copy(uri)? {
            return self.open_received_copy(copy);
        }
        let mut effective_uri = uri.to_string();
        if let Some(folder_id) = folder_id {
            let old_folder_uri = self.folders.get(folder_id)?.map(|f| f.uri);
            let folder = self.ensure_folder_alive(folder_id)?;
            if let Some(old_folder_uri) = old_folder_uri
                && old_folder_uri != folder.uri
            {
                let old_prefix = format!("ieum-tree:{old_folder_uri}#");
                if let Some(suffix) = effective_uri.strip_prefix(&old_prefix) {
                    effective_uri = format!("ieum-tree:{}#{suffix}", folder.uri);
                }
            }
        }
        let picked = self
            .bridge
            .open_persistent_uri(&effective_uri)
            .map_err(|e| home::map_fs_error_in(e, folder_id.is_some()))?;
        self.ensure_openable_picked(&picked)?;
        if picked.uri != effective_uri {
            let old_key = persistent_doc_key(&effective_uri);
            let _ = self.rekey_document(&old_key, &effective_uri, &picked.uri, &picked.name);
        }
        self.activate_picked_in(picked, true, folder_id)
    }

    #[doc(hidden)]
    pub fn open_document_uri_for_test(
        &self,
        uri: &str,
        folder_id: Option<&str>,
    ) -> MobileResult<MobileDocSession> {
        self.open_document_uri(uri, folder_id)
    }

    /// Checks a linked folder's grant and persists a refreshed bookmark when iOS reports the
    /// stored folder bookmark was stale. Returns the grant state and the current folder URI.
    pub(crate) fn check_and_refresh_folder_grant(
        &self,
        folder: &home::StoredFolder,
    ) -> (FolderGrantState, String) {
        let (state, refreshed) = self.bridge.check_folder_grant_with_refresh(&folder.uri);
        if state == FolderGrantState::Alive
            && let Some(fresh_uri) = refreshed
            && !fresh_uri.is_empty()
            && fresh_uri != folder.uri
        {
            if self
                .refresh_folder_uri(&folder.id, &folder.uri, &fresh_uri)
                .is_ok()
            {
                return (state, fresh_uri);
            }
        }
        (state, folder.uri.clone())
    }

    /// Replaces a stale linked-folder bookmark in `folders.json` and updates any `ieum-tree:`
    /// recent, favorite, backup, recovery, and reader rows that point through that folder.
    fn refresh_folder_uri(
        &self,
        folder_id: &str,
        old_uri: &str,
        new_uri: &str,
    ) -> MobileResult<()> {
        let updated = self.folders.update(|folders| {
            let mut changed = false;
            for entry in folders.iter_mut() {
                if entry.id == folder_id && entry.uri == old_uri {
                    entry.uri = new_uri.to_string();
                    changed = true;
                }
            }
            Ok(changed)
        })?;
        if !updated {
            return Ok(());
        }
        let old_prefix = format!("ieum-tree:{old_uri}#");
        let new_prefix = format!("ieum-tree:{new_uri}#");
        let mut to_rekey: Vec<(String, String, String, String)> = Vec::new();
        if let Ok(rows) = self.recent.rows() {
            for row in rows {
                if let Some(suffix) = row.uri.strip_prefix(&old_prefix) {
                    let next_uri = format!("{new_prefix}{suffix}");
                    to_rekey.push((row.doc_key, row.uri, next_uri, row.name));
                }
            }
        }
        if let Ok(favs) = self.favorites.load() {
            for fav in favs.favorites {
                if let Some(suffix) = fav.uri.strip_prefix(&old_prefix) {
                    if !to_rekey.iter().any(|(_, u, _, _)| u == &fav.uri) {
                        let next_uri = format!("{new_prefix}{suffix}");
                        to_rekey.push((fav.doc_key, fav.uri, next_uri, fav.name));
                    }
                }
            }
        }
        for (old_key, child_old_uri, child_new_uri, name) in to_rekey {
            let _ = self.rekey_document(&old_key, &child_old_uri, &child_new_uri, &name);
        }
        Ok(())
    }

    /// Fails with `mobile.home.folderLost` when the linked folder is gone or its grant is lost.
    pub(crate) fn ensure_folder_alive(&self, folder_id: &str) -> MobileResult<home::StoredFolder> {
        let mut folder = self
            .folders
            .get(folder_id)?
            .ok_or_else(|| home::folder_lost("folder is not linked"))?;
        let (state, current_uri) = self.check_and_refresh_folder_grant(&folder);
        match state {
            FolderGrantState::Alive => {
                folder.uri = current_uri;
                Ok(folder)
            }
            _ => Err(home::folder_lost("folder grant lost")),
        }
    }

    /// Opens bytes that have no document location as a read-only, ephemeral session that is
    /// not added to the recent list. The open gate applies.
    pub(crate) fn open_local(&self, name: &str, source: LocalSource) -> MobileResult<MobileDocSession> {
        let format = self.ensure_openable_name(name)?;
        let session = MobileDocSession {
            session_id: Uuid::new_v4().to_string(),
            doc_key: untitled_doc_key(),
            name: name.to_string(),
            ext: format.ext().to_string(),
            format,
            writable: false,
            ephemeral: true,
            uri_hint: Some(name.to_string()),
        };
        let old_path = self.sessions.lock().unwrap().stage(ActiveSession {
            session: session.clone(),
            uri: None,
            local: Some(source),
            encrypted: false,
            distribution: false,
            content_protected: false,
            hwp_baseline: None,
            hwp_password: None,
            staged_text_path: None,
        });
        if let Some(path) = old_path {
            let _ = std::fs::remove_file(path);
        }
        Ok(session)
    }

    /// Parks a single received document (copied into the app cache) for
    /// `consume_pending_open_intent`, the path single documents always take.
    pub(crate) fn defer_received_document(&self, name: String, path: PathBuf) {
        self.deferred_docs
            .lock()
            .unwrap()
            .push_back(DeferredDoc { name, path });
    }

    pub fn consume_pending_open_intent(&self) -> MobileResult<Option<MobileDocSession>> {
        let deferred = self.deferred_docs.lock().unwrap().pop_front();
        if let Some(doc) = deferred {
            self.ensure_openable_name(&doc.name)?;
            // Kept so it can be opened again from the recent list; if keeping fails it still opens.
            if let Ok(bytes) = std::fs::read(&doc.path)
                && let Ok(session) = self.open_received(&doc.name, &bytes)
            {
                return Ok(Some(session));
            }
            return Ok(Some(self.open_local(&doc.name, LocalSource::CacheFile(doc.path))?));
        }
        let Some(picked) = self.bridge.take_pending_open_intent() else {
            return Ok(None);
        };
        self.ensure_openable_picked(&picked)?;
        if picked.ephemeral {
            // The sending app's grant ends with this visit (KakaoTalk, Drive "Open with").
            if let Ok(bytes) = self.bridge.read_uri_bytes(&picked.uri)
                && let Ok(session) = self.open_received(&picked.name, &bytes)
            {
                return Ok(Some(session));
            }
        }
        Ok(Some(self.activate_picked(picked, true)?))
    }

    pub fn read_file_bytes(&self, session_id: &str) -> MobileResult<ReadFileBytesResult> {
        let (uri, local, format) = {
            let active = self.active_session(session_id)?;
            (active.uri, active.local, active.session.format)
        };
        const DOCX_READ_MAX_BYTES: usize = 32 * 1024 * 1024;
        let docx_too_large = || MobileError::new(MobileErrorCode::InvalidArgument, "mobile.docx.tooLarge");
        let raw = match (local, uri) {
            (Some(local), _) if format == MobileDocFormat::Docx => local
                .read_bounded(DOCX_READ_MAX_BYTES)
                .map_err(|err| if err.message_key == "mobile.print.tooLarge" { docx_too_large() } else { err })?,
            (None, Some(uri)) if format == MobileDocFormat::Docx => self.bridge
                .read_uri_bytes_bounded(&uri, DOCX_READ_MAX_BYTES)
                .map_err(map_fs_error)?
                .ok_or_else(docx_too_large)?,
            (Some(local), _) => local.read()?,
            (None, Some(uri)) => self.bridge.read_uri_bytes(&uri).map_err(map_fs_error)?,
            (None, None) => {
                return Ok(ReadFileBytesResult {
                    bytes_base64: B64.encode([]),
                    tracking_dropped: None,
                    encrypted: None,
                    distribution: None,
                });
            }
        };
        if format.is_hwp_family() {
            let prepared = prepare_hwp_for_open(raw, format)?;
            let baseline = if !prepared.encrypted && !prepared.distribution {
                Some(extract_hwp_baseline(&prepared.bytes, format))
            } else {
                None
            };
            if let Some(active) = self.sessions.lock().unwrap().find_mut(session_id) {
                active.encrypted = prepared.encrypted;
                active.distribution = prepared.distribution;
                active.hwp_baseline = baseline;
            }
            return Ok(ReadFileBytesResult {
                bytes_base64: B64.encode(&prepared.bytes),
                tracking_dropped: Some(prepared.tracking_dropped),
                encrypted: Some(prepared.encrypted),
                distribution: Some(prepared.distribution),
            });
        }
        if format == MobileDocFormat::Docx && thumbnails::is_ole2_encrypted_ooxml(&raw) {
            return Err(MobileError::new(MobileErrorCode::InvalidArgument, "mobile.docx.encrypted"));
        }
        let non_hwp_encrypted = match format {
            MobileDocFormat::Pdf => print::pdf_bytes_have_encrypt_dict(&raw),
            MobileDocFormat::Xlsx | MobileDocFormat::Pptx => {
                thumbnails::is_ole2_encrypted_ooxml(&raw)
            }
            _ => false,
        };
        if non_hwp_encrypted
            && let Some(active) = self.sessions.lock().unwrap().find_mut(session_id)
        {
            active.content_protected = true;
        }
        Ok(ReadFileBytesResult {
            bytes_base64: B64.encode(&raw),
            tracking_dropped: None,
            encrypted: None,
            distribution: None,
        })
    }

    fn ensure_staged_text_path(&self, session_id: &str) -> MobileResult<(PathBuf, u64)> {
        let (local, staged, uri) = {
            let active = self.active_session(session_id)?;
            (active.local, active.staged_text_path, active.uri)
        };
        if let Some(path) = staged
            && path.is_file()
        {
            let size = std::fs::metadata(&path).map_err(io_error)?.len();
            return Ok((path, size));
        }
        if let Some(LocalSource::CacheFile(path)) = local {
            let size = std::fs::metadata(&path).map_err(io_error)?.len();
            return Ok((path, size));
        }
        let Some(uri) = uri else {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.text.noSource",
                "untitled session has no backing file",
            ));
        };
        let dirs = self.bridge.native_dirs().map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.detail)
        })?;
        let chunk_dir = dirs.cache_dir.join(TEXT_CHUNKS_RELATIVE_DIR);
        std::fs::create_dir_all(&chunk_dir).map_err(io_error)?;
        let staged_path = chunk_dir.join(format!("{session_id}.bin"));
        let size = self
            .bridge
            .copy_uri_to_file(&uri, &staged_path)
            .map_err(map_fs_error)?;
        if let Some(active) = self.sessions.lock().unwrap().find_mut(session_id) {
            active.staged_text_path = Some(staged_path.clone());
        } else {
            let _ = std::fs::remove_file(&staged_path);
        }
        Ok((staged_path, size))
    }

    fn read_path_range(path: &Path, offset: u64, length: usize) -> MobileResult<(Vec<u8>, u64)> {
        let mut file = std::fs::File::open(path).map_err(io_error)?;
        let total = file.metadata().map_err(io_error)?.len();
        if offset >= total || length == 0 {
            return Ok((Vec::new(), total));
        }
        file.seek(SeekFrom::Start(offset)).map_err(io_error)?;
        let want = (total - offset).min(length as u64) as usize;
        let mut buf = Vec::with_capacity(want);
        file.take(want as u64).read_to_end(&mut buf).map_err(io_error)?;
        Ok((buf, total))
    }

    /// Probes a Markdown/plain-text session: returns the full file inline when it fits within
    /// `inline_max_bytes`, otherwise streams it to cache once and returns the first 64 KiB prefix
    /// so the UI can detect encoding once and fetch byte ranges on demand.
    pub fn text_probe(&self, session_id: &str, inline_max_bytes: usize) -> MobileResult<TextProbeResult> {
        let (local, staged, uri) = {
            let active = self.active_session(session_id)?;
            (active.local, active.staged_text_path, active.uri)
        };
        if let Some(path) = staged.filter(|p| p.is_file()) {
            let total = std::fs::metadata(&path).map_err(io_error)?.len();
            if total <= inline_max_bytes as u64 {
                let raw = std::fs::read(&path).map_err(io_error)?;
                return Ok(TextProbeResult {
                    total_bytes: raw.len() as u64,
                    inline: true,
                    bytes_base64: B64.encode(&raw),
                });
            }
            let (prefix, total) = Self::read_path_range(&path, 0, TEXT_PROBE_PREFIX_BYTES)?;
            return Ok(TextProbeResult {
                total_bytes: total,
                inline: false,
                bytes_base64: B64.encode(&prefix),
            });
        }
        if let Some(LocalSource::CacheFile(path)) = local {
            let total = std::fs::metadata(&path).map_err(io_error)?.len();
            if total <= inline_max_bytes as u64 {
                let raw = std::fs::read(&path).map_err(io_error)?;
                return Ok(TextProbeResult {
                    total_bytes: raw.len() as u64,
                    inline: true,
                    bytes_base64: B64.encode(&raw),
                });
            }
            let (prefix, total) = Self::read_path_range(&path, 0, TEXT_PROBE_PREFIX_BYTES)?;
            return Ok(TextProbeResult {
                total_bytes: total,
                inline: false,
                bytes_base64: B64.encode(&prefix),
            });
        }
        let Some(uri) = uri else {
            return Ok(TextProbeResult {
                total_bytes: 0,
                inline: true,
                bytes_base64: String::new(),
            });
        };
        if let Some(raw) = self
            .bridge
            .read_uri_bytes_bounded(&uri, inline_max_bytes)
            .map_err(map_fs_error)?
        {
            return Ok(TextProbeResult {
                total_bytes: raw.len() as u64,
                inline: true,
                bytes_base64: B64.encode(&raw),
            });
        }
        let (path, total) = self.ensure_staged_text_path(session_id)?;
        let (prefix, _) = Self::read_path_range(&path, 0, TEXT_PROBE_PREFIX_BYTES)?;
        Ok(TextProbeResult {
            total_bytes: total,
            inline: false,
            bytes_base64: B64.encode(&prefix),
        })
    }

    /// Reads `[offset, offset + length)` from a text session, staging remote URIs once on demand.
    pub fn text_read_range(
        &self,
        session_id: &str,
        offset: u64,
        length: usize,
    ) -> MobileResult<TextRangeResult> {
        let capped_len = length.min(TEXT_RANGE_MAX_BYTES);
        let (path, _) = self.ensure_staged_text_path(session_id)?;
        let (bytes, total) = Self::read_path_range(&path, offset, capped_len)?;
        Ok(TextRangeResult {
            offset: offset.min(total),
            total_bytes: total,
            bytes_base64: B64.encode(&bytes),
        })
    }

    pub fn hwp_new_tabs(
        &self,
        session_id: &str,
        bytes_base64: &str,
        format: MobileDocFormat,
    ) -> MobileResult<Vec<TabSpot>> {
        let active = self.active_session(session_id)?;
        if active.encrypted || active.distribution {
            return Ok(Vec::new());
        }
        let bytes = B64.decode(bytes_base64).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InvalidArgument, "mobile.decode.base64", e.to_string())
        })?;
        Ok(find_new_tabs(&bytes, format))
    }

    pub fn save_file_bytes(
        &self,
        session_id: &str,
        bytes_base64: &str,
        hwp_fix: Option<HwpFixPayload>,
    ) -> MobileResult<SaveFileBytesResult> {
        let raw_bytes = B64.decode(bytes_base64).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InvalidArgument, "mobile.decode.base64", e.to_string())
        })?;
        self.save_decoded(session_id, raw_bytes, hwp_fix)
    }

    /// Saves the local file `src` over the active document, with the same checks as
    /// `save_file_bytes` (for editors whose engine writes a file, e.g. a spreadsheet working
    /// copy). HWP documents go through the same fixes and first-overwrite backup; other formats
    /// stream from the file without loading it into memory.
    pub fn save_file_from_path(
        &self,
        session_id: &str,
        src: &Path,
        hwp_fix: Option<HwpFixPayload>,
    ) -> MobileResult<SaveFileBytesResult> {
        let (active, uri) = self.writable_active(session_id)?;
        let format = hwp_fix
            .as_ref()
            .map(|f| f.format)
            .unwrap_or(active.session.format);
        if format.is_hwp_family() {
            let raw_bytes = std::fs::read(src).map_err(io_error)?;
            return self.save_decoded(session_id, raw_bytes, hwp_fix);
        }
        let work_dir = self.write_work_dir()?;
        write_uri_from_file(self.bridge.as_ref(), &uri, src, &work_dir).map_err(map_fs_error)?;
        let _ = self.recovery.discard(&active.session.doc_key);
        Ok(SaveFileBytesResult {
            ok: true,
            backup_id: None,
            tails_lost: None,
            memos_lost: None,
        })
    }

    /// "Save as" from a local file: HWP documents go through HWP save fixes, while other formats
    /// stream directly from `src` to the picked location without loading the file into memory.
    pub fn save_as_file_from_path(
        &self,
        session_id: Option<&str>,
        suggested_name: &str,
        format: MobileDocFormat,
        src: &Path,
        hwp_fix: Option<HwpFixPayload>,
    ) -> MobileResult<MobileDocSession> {
        if format.is_hwp_family() {
            let raw_bytes = std::fs::read(src).map_err(io_error)?;
            return self.save_as_decoded(session_id, suggested_name, format, raw_bytes, hwp_fix);
        }
        let prev_active = self.lookup_prev_session(session_id);
        if let Some(prev) = &prev_active
            && (prev.encrypted || prev.distribution)
        {
            return Err(MobileError::with_detail(
                MobileErrorCode::PasswordProtected,
                "mobile.hwp.passwordProtected",
                "encrypted or distribution HWP documents cannot be saved",
            ));
        }
        let picked = self
            .bridge
            .create_save_file(suggested_name, format.mime())
            .map_err(map_fs_error)?;
        let work_dir = self.write_work_dir()?;
        write_new_uri_from_file(self.bridge.as_ref(), &picked.uri, src, &work_dir)
            .map_err(map_fs_error)?;
        if let Some(prev) = &prev_active {
            let _ = self.recovery.discard(&prev.session.doc_key);
        }
        let prev_id = prev_active.as_ref().map(|p| p.session.session_id.as_str());
        self.replace_saved_as_slot(prev_id, picked)
    }

    /// Copies the active document into the local file `dest` (replaced if it exists), e.g. a
    /// working copy for an engine that reads files. Returns the byte count.
    pub fn copy_session_to_file(&self, session_id: &str, dest: &Path) -> MobileResult<u64> {
        let active = self.active_session(session_id)?;
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).map_err(io_error)?;
        }
        match (&active.local, &active.uri) {
            (Some(local), _) => {
                let bytes = local.read()?;
                std::fs::write(dest, &bytes).map_err(io_error)?;
                Ok(bytes.len() as u64)
            }
            (None, Some(uri)) => self.bridge.copy_uri_to_file(uri, dest).map_err(map_fs_error),
            (None, None) => Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.save.noUri",
                "untitled session has no document to copy",
            )),
        }
    }

    fn lookup_prev_session(&self, session_id: Option<&str>) -> Option<ActiveSession> {
        let guard = self.sessions.lock().unwrap();
        match session_id {
            Some(sid) => guard.find(sid).cloned(),
            None => guard.active.clone().or_else(|| guard.pending.clone()),
        }
    }

    /// A session and where its document lies, for whoever writes the document without the bytes
    /// going through the WebView.
    pub(crate) fn session_place(&self, session_id: &str) -> MobileResult<(MobileDocSession, Option<String>)> {
        let active = self.active_session(session_id)?;
        Ok((active.session, active.uri))
    }

    /// The session goes on in `picked`, which has been written already.
    pub(crate) fn saved_as(&self, session_id: &str, picked: PickedFile) -> MobileResult<MobileDocSession> {
        self.replace_saved_as_slot(Some(session_id), picked)
    }

    fn active_session(&self, session_id: &str) -> MobileResult<ActiveSession> {
        let guard = self.sessions.lock().unwrap();
        guard.find(session_id).cloned().ok_or_else(|| {
            MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.session.notFound",
                "unknown active sessionId",
            )
        })
    }

    /// The active session and its document location, when it can be written in place.
    fn writable_active(&self, session_id: &str) -> MobileResult<(ActiveSession, String)> {
        let active = self.active_session(session_id)?;
        if active.session.ephemeral || !active.session.writable {
            return Err(MobileError::with_detail(
                MobileErrorCode::ReadOnlyUri,
                "mobile.save.readOnly",
                "session URI is not writable in-place",
            ));
        }
        let Some(uri) = active.uri.clone() else {
            return Err(MobileError::with_detail(
                MobileErrorCode::ReadOnlyUri,
                "mobile.save.noUri",
                "untitled session requires Save As",
            ));
        };
        Ok((active, uri))
    }

    /// `<cache>/ieum-tmp/home/write`, where a document's original is kept while it is written.
    pub(crate) fn write_work_dir(&self) -> MobileResult<PathBuf> {
        let dirs = self.bridge.native_dirs().map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.detail)
        })?;
        let dir = dirs.cache_dir.join(WRITE_WORK_RELATIVE_DIR);
        std::fs::create_dir_all(&dir).map_err(io_error)?;
        Ok(dir)
    }

    fn save_decoded(
        &self,
        session_id: &str,
        raw_bytes: Vec<u8>,
        hwp_fix: Option<HwpFixPayload>,
    ) -> MobileResult<SaveFileBytesResult> {
        let (active, uri) = self.writable_active(session_id)?;

        let format = hwp_fix
            .as_ref()
            .map(|f| f.format)
            .unwrap_or(active.session.format);

        let mut final_bytes = raw_bytes;
        let mut backup_id = None;
        let mut tails_lost = None;
        let mut memos_lost = None;

        if format.is_hwp_family() {
            if active.encrypted || active.distribution {
                return Err(MobileError::with_detail(
                    MobileErrorCode::PasswordProtected,
                    "mobile.hwp.passwordProtected",
                    "encrypted or distribution HWP documents cannot be overwritten",
                ));
            }
            validate_hwp_magic(&final_bytes, format)?;
            let inspected = inspect_hwp_container(&final_bytes, format);
            if inspected.encrypted || inspected.distribution {
                return Err(MobileError::with_detail(
                    MobileErrorCode::PasswordProtected,
                    "mobile.hwp.passwordProtected",
                    "encrypted or distribution HWP documents cannot be saved",
                ));
            }
            let fixed = apply_hwp_save_fixes(
                final_bytes,
                format,
                active.hwp_baseline.as_ref(),
                hwp_fix.as_ref(),
            );
            final_bytes = fixed.bytes;
            if fixed.tails_lost {
                tails_lost = Some(true);
            }
            if fixed.memos_lost > 0 {
                memos_lost = Some(fixed.memos_lost);
            }
            if let Some(password) = &active.hwp_password {
                final_bytes = relock_hwp(&final_bytes, format, password)?;
            }

            // Single-owner pre-overwrite backup gate before first overwrite of this docKey.
            let already_backed_up = self
                .backed_up_keys
                .lock()
                .unwrap()
                .contains(&active.session.doc_key);
            if !already_backed_up {
                if self.fail_backup_for_test.load(Ordering::SeqCst) {
                    return Err(MobileError::with_detail(
                        MobileErrorCode::BackupFailed,
                        "mobile.backup.failed",
                        "injected backup failure",
                    ));
                }
                let orig_disk_bytes = self.bridge.read_uri_bytes(&uri).map_err(|e| {
                    MobileError::with_detail(
                        MobileErrorCode::BackupFailed,
                        "mobile.backup.readOriginalFailed",
                        e.detail,
                    )
                })?;
                let entry = self.backups.create_backup(
                    &active.session.doc_key,
                    &uri,
                    &active.session.name,
                    format,
                    &orig_disk_bytes,
                )?;
                self.backed_up_keys
                    .lock()
                    .unwrap()
                    .insert(active.session.doc_key.clone());
                backup_id = Some(entry.backup_id);
            }
        }

        self.bridge
            .write_uri_bytes_atomic(&uri, &final_bytes)
            .map_err(map_fs_error)?;
        let _ = self.recovery.discard(&active.session.doc_key);

        Ok(SaveFileBytesResult {
            ok: true,
            backup_id,
            tails_lost,
            memos_lost,
        })
    }

    pub fn save_as_file_bytes(
        &self,
        session_id: Option<&str>,
        suggested_name: &str,
        format: MobileDocFormat,
        bytes_base64: &str,
        hwp_fix: Option<HwpFixPayload>,
    ) -> MobileResult<MobileDocSession> {
        self.save_as_file_bytes_with_guard(
            session_id,
            suggested_name,
            format,
            bytes_base64,
            hwp_fix,
            false,
        )
    }

    pub fn save_as_file_bytes_with_guard(
        &self,
        session_id: Option<&str>,
        suggested_name: &str,
        format: MobileDocFormat,
        bytes_base64: &str,
        hwp_fix: Option<HwpFixPayload>,
        forbid_same_target: bool,
    ) -> MobileResult<MobileDocSession> {
        let prev_active = self.lookup_prev_session(session_id);
        if let Some(prev) = &prev_active
            && (prev.encrypted || prev.distribution)
        {
            return Err(MobileError::with_detail(
                MobileErrorCode::PasswordProtected,
                "mobile.hwp.passwordProtected",
                "encrypted or distribution HWP documents cannot be saved",
            ));
        }
        let raw_bytes = B64.decode(bytes_base64).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InvalidArgument, "mobile.decode.base64", e.to_string())
        })?;
        self.save_as_checked(
            prev_active,
            suggested_name,
            format,
            raw_bytes,
            hwp_fix,
            forbid_same_target,
        )
    }

    fn save_as_decoded(
        &self,
        session_id: Option<&str>,
        suggested_name: &str,
        format: MobileDocFormat,
        raw_bytes: Vec<u8>,
        hwp_fix: Option<HwpFixPayload>,
    ) -> MobileResult<MobileDocSession> {
        let prev_active = self.lookup_prev_session(session_id);
        if let Some(prev) = &prev_active
            && (prev.encrypted || prev.distribution)
        {
            return Err(MobileError::with_detail(
                MobileErrorCode::PasswordProtected,
                "mobile.hwp.passwordProtected",
                "encrypted or distribution HWP documents cannot be saved",
            ));
        }
        self.save_as_checked(prev_active, suggested_name, format, raw_bytes, hwp_fix, false)
    }

    fn save_as_checked(
        &self,
        prev_active: Option<ActiveSession>,
        suggested_name: &str,
        format: MobileDocFormat,
        raw_bytes: Vec<u8>,
        hwp_fix: Option<HwpFixPayload>,
        forbid_same_target: bool,
    ) -> MobileResult<MobileDocSession> {

        let mut final_bytes = raw_bytes;
        if format.is_hwp_family() {
            validate_hwp_magic(&final_bytes, format)?;
            let inspected = inspect_hwp_container(&final_bytes, format);
            if inspected.encrypted || inspected.distribution {
                return Err(MobileError::with_detail(
                    MobileErrorCode::PasswordProtected,
                    "mobile.hwp.passwordProtected",
                    "encrypted or distribution HWP documents cannot be saved",
                ));
            }
            let fixed = apply_hwp_save_fixes(
                final_bytes,
                format,
                prev_active.as_ref().and_then(|a| a.hwp_baseline.as_ref()),
                hwp_fix.as_ref(),
            );
            final_bytes = fixed.bytes;
        }
        // A document opened with a password is saved under any name with that password.
        let carried_password = prev_active
            .as_ref()
            .and_then(|prev| prev.hwp_password.clone())
            .filter(|_| format.is_hwp_family());
        if let Some(password) = &carried_password {
            final_bytes = relock_hwp(&final_bytes, format, password)?;
        }

        let picked = self
            .bridge
            .create_save_file(suggested_name, format.mime())
            .map_err(map_fs_error)?;
        if forbid_same_target
            && prev_active
                .as_ref()
                .is_some_and(|prev| is_same_document_target(prev, &picked))
        {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.saveAs.sameAsOriginal",
                "cannot overwrite the original document; choose a different file",
            ));
        }
        self.bridge
            .write_uri_bytes_atomic(&picked.uri, &final_bytes)
            .map_err(map_fs_error)?;
        if let Some(prev) = &prev_active {
            let _ = self.recovery.discard(&prev.session.doc_key);
        }
        let prev_id = prev_active.as_ref().map(|p| p.session.session_id.as_str());
        let session = self.replace_saved_as_slot(prev_id, picked)?;
        if let Some(password) = carried_password
            && let Some(saved) = self.sessions.lock().unwrap().find_mut(&session.session_id)
        {
            saved.hwp_password = Some(password);
            saved.content_protected = true;
        }
        Ok(session)
    }

    /// Opens a protected HWP/HWPX document with `password`. On success the session keeps the
    /// password (saves lock the file with it again) and the plain document comes back like
    /// `read_file_bytes` does; recovery copies, thumbnails, and printing stay off for it.
    /// A wrong password is `PASSWORD_PROTECTED` with `mobile.hwp.wrongPassword`.
    pub fn hwp_unlock(&self, session_id: &str, password: String) -> MobileResult<ReadFileBytesResult> {
        let (uri, local, format) = {
            let active = self.active_session(session_id)?;
            (active.uri, active.local, active.session.format)
        };
        let password = HwpPassword::new(password);
        if !format.is_hwp_family() {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.hwp.notHwp",
                "only HWP and HWPX documents are opened here",
            ));
        }
        let raw = match (local, uri) {
            (Some(local), _) => local.read()?,
            (None, Some(uri)) => self.bridge.read_uri_bytes(&uri).map_err(map_fs_error)?,
            (None, None) => {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.save.noUri",
                    "untitled session has no document to open",
                ));
            }
        };
        if hwp_password_kind(&raw, format) != HwpPasswordKind::Protected {
            return Err(password_unsupported());
        }
        let plain = unlock_hwp(&raw, format, &password).map_err(|err| match err {
            HwpPasswordError::WrongPassword => {
                MobileError::new(MobileErrorCode::PasswordProtected, "mobile.hwp.wrongPassword")
            }
            HwpPasswordError::Unsupported => password_unsupported(),
        })?;
        let prepared = prepare_hwp_for_open(plain, format)?;
        if prepared.encrypted || prepared.distribution {
            return Err(password_unsupported());
        }
        let baseline = extract_hwp_baseline(&prepared.bytes, format);
        {
            let mut guard = self.sessions.lock().unwrap();
            let active = guard.find_mut(session_id).ok_or_else(|| {
                MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.session.notFound",
                    "unknown active sessionId",
                )
            })?;
            active.encrypted = false;
            active.distribution = false;
            active.content_protected = true;
            active.hwp_baseline = Some(baseline);
            active.hwp_password = Some(password);
        }
        Ok(ReadFileBytesResult {
            bytes_base64: B64.encode(&prepared.bytes),
            tracking_dropped: Some(prepared.tracking_dropped),
            encrypted: Some(false),
            distribution: Some(false),
        })
    }

    pub fn share_file(
        &self,
        session_id: &str,
        suggested_name: &str,
        mode: MobileShareMode,
        bytes_base64: Option<&str>,
    ) -> MobileResult<()> {
        let active = self.active_session(session_id)?;

        if (active.encrypted || active.distribution) && mode == MobileShareMode::Edited {
            return Err(MobileError::with_detail(
                MobileErrorCode::PasswordProtected,
                "mobile.share.protectedOriginalOnly",
                "encrypted or distribution HWP documents may only share unmodified original bytes",
            ));
        }

        if mode == MobileShareMode::Original
            && let Some(staged_src) = active
                .staged_text_path
                .as_ref()
                .filter(|p| p.is_file())
                .cloned()
                .or_else(|| match &active.local {
                    Some(LocalSource::CacheFile(p)) if p.is_file() => Some(p.clone()),
                    _ => None,
                })
            && let Ok(dirs) = self.bridge.native_dirs()
        {
            let share_dir = dirs.share_temp_dir.join(format!("orig-{}", Uuid::new_v4()));
            if std::fs::create_dir_all(&share_dir).is_ok() {
                let safe_name = Path::new(suggested_name)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("document.txt");
                let dest = share_dir.join(safe_name);
                if std::fs::copy(&staged_src, &dest).is_ok() {
                    let format = MobileDocFormat::from_name(suggested_name);
                    return self
                        .bridge
                        .share_file_from_path(&dest, suggested_name, format.mime())
                        .map_err(map_fs_error);
                }
            }
        }

        let bytes = match mode {
            MobileShareMode::Original => {
                if let Some(local) = &active.local {
                    local.read()?
                } else {
                    let uri = active.uri.as_deref().ok_or_else(|| {
                        MobileError::with_detail(
                            MobileErrorCode::InvalidArgument,
                            "mobile.share.noOriginalUri",
                            "untitled session has no original file to share",
                        )
                    })?;
                    self.bridge.read_uri_bytes(uri).map_err(map_fs_error)?
                }
            }
            MobileShareMode::Edited => {
                let raw = bytes_base64.ok_or_else(|| {
                    MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.share.missingBytes",
                        "edited share requires bytesBase64",
                    )
                })?;
                let decoded = B64.decode(raw).map_err(|e| {
                    MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.decode.base64",
                        e.to_string(),
                    )
                })?;
                // An edited copy of a document opened with a password leaves locked.
                match &active.hwp_password {
                    Some(password) if active.session.format.is_hwp_family() => {
                        relock_hwp(&decoded, active.session.format, password)?
                    }
                    _ => decoded,
                }
            }
        };
        let format = MobileDocFormat::from_name(suggested_name);
        self.bridge
            .share_file_bytes(suggested_name, format.mime(), &bytes)
            .map_err(map_fs_error)
    }

    pub fn list_recent_docs(&self) -> MobileResult<Vec<RecentDocEntry>> {
        self.recent.list()
    }

    pub fn remove_recent_doc(&self, id: &str) -> MobileResult<()> {
        if let Ok(rows) = self.recent.rows()
            && let Some(row) = rows.into_iter().find(|r| r.id == id)
        {
            self.evict_thumbnail_cache(&row.doc_key);
        }
        self.recent.remove(id)?;
        self.prune_received();
        Ok(())
    }

    /// Removes any cached thumbnail associated with `doc_key`.
    pub(crate) fn evict_thumbnail_cache(&self, doc_key: &str) {
        if let Ok(dirs) = self.bridge.native_dirs() {
            ThumbnailCache::evict(&dirs.cache_dir, doc_key);
        }
    }

    /// Marks an open session as password-protected for print/PDF export/thumbnail guards
    /// without blocking format-specific re-encrypted saves (e.g. Sheets).
    pub(crate) fn mark_session_encrypted(&self, session_id: &str) {
        if let Some(active) = self.sessions.lock().unwrap().find_mut(session_id) {
            active.content_protected = true;
        }
    }

    /// True if an active or staged session for `doc_key` is marked encrypted, distribution, or password-protected.
    pub(crate) fn is_protected_doc_key(&self, doc_key: &str) -> bool {
        let guard = self.sessions.lock().unwrap();
        [guard.active.as_ref(), guard.pending.as_ref()]
            .into_iter()
            .flatten()
            .any(|s| {
                s.session.doc_key == doc_key
                    && (s.encrypted || s.distribution || s.content_protected)
            })
    }

    fn print_context_for_session(&self, session_id: &str) -> MobileResult<PrintSessionContext> {
        let active = self.active_session(session_id)?;
        Ok(PrintSessionContext {
            session_id: active.session.session_id,
            format: active.session.format,
            name: active.session.name,
            uri: active.uri,
            local: active.local,
            encrypted: active.encrypted || active.content_protected,
            distribution: active.distribution,
        })
    }

    pub fn print_stage_begin(
        &self,
        session_id: &str,
        suggested_name: &str,
        target: PdfStageTarget,
        expected_bytes: Option<usize>,
    ) -> MobileResult<String> {
        let ctx = self.print_context_for_session(session_id)?;
        self.print_staging
            .begin(&ctx, suggested_name, target, expected_bytes, self.bridge.as_ref())
    }

    pub fn print_stage_append(&self, stage_id: &str, chunk_base64: &str) -> MobileResult<usize> {
        self.print_staging.append(stage_id, chunk_base64)
    }

    /// Finishes a PDF stage. Returns the picked file name for the `save` target, `None` for
    /// print and share. Saving writes only the new file: the session, recent list, recovery
    /// copies, and the original document stay as they are.
    pub fn print_stage_finish(
        &self,
        stage_id: &str,
        session_id: &str,
    ) -> MobileResult<Option<String>> {
        // Re-check session protection before handing off to OS print/share/save.
        let active = self.active_session(session_id)?;
        let ctx = self.print_context_for_session(session_id)?;
        if ctx.encrypted || ctx.distribution {
            self.print_staging.abort(stage_id);
            return Err(MobileError::with_detail(
                MobileErrorCode::PasswordProtected,
                "mobile.print.protectedRefused",
                "encrypted or distribution documents cannot be printed or exported as PDF",
            ));
        }
        self.print_staging.finish_with_target_guard(
            stage_id,
            session_id,
            ctx.format,
            self.bridge.as_ref(),
            &|picked| is_same_document_target(&active, picked),
        )
    }

    pub fn print_stage_abort(&self, stage_id: &str) {
        self.print_staging.abort(stage_id);
    }

    pub fn print_session_pdf(&self, session_id: &str) -> MobileResult<()> {
        let ctx = self.print_context_for_session(session_id)?;
        self.print_staging
            .print_unmodified_session_pdf(&ctx, self.bridge.as_ref())
    }

    pub fn recovery_write(
        &self,
        doc_key: &str,
        format: MobileDocFormat,
        title: &str,
        bytes_base64: &str,
    ) -> MobileResult<()> {
        // Encrypted documents never write recovery copies.
        {
            let guard = self.sessions.lock().unwrap();
            let is_protected = [guard.active.as_ref(), guard.pending.as_ref()]
                .into_iter()
                .flatten()
                .any(|s| {
                    s.session.doc_key == doc_key
                        && (s.encrypted || s.distribution || s.hwp_password.is_some())
                });
            if is_protected {
                return Ok(());
            }
        }
        let bytes = B64.decode(bytes_base64).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InvalidArgument, "mobile.decode.base64", e.to_string())
        })?;
        self.recovery.write(doc_key, format, title, &bytes)?;
        Ok(())
    }

    pub fn recovery_list(&self) -> MobileResult<Vec<RecoveryEntry>> {
        self.recovery.list()
    }

    pub fn recovery_read(&self, doc_key: &str) -> MobileResult<String> {
        let bytes = self.recovery.read(doc_key)?;
        Ok(B64.encode(bytes))
    }

    pub fn recovery_discard(&self, doc_key: &str) -> MobileResult<()> {
        self.recovery.discard(doc_key)
    }

    pub fn hwp_backup_list(&self) -> MobileResult<Vec<HwpBackupEntry>> {
        self.backups.list()
    }

    pub fn hwp_backup_restore(
        &self,
        backup_id: &str,
        target: RestoreTarget,
    ) -> MobileResult<RestoreBackupResult> {
        let (entry, orig_uri, bytes) = self.backups.read_entry(backup_id)?;
        match target {
            RestoreTarget::InPlace => {
                self.bridge
                    .write_uri_bytes_atomic(&orig_uri, &bytes)
                    .map_err(map_fs_error)?;
                Ok(RestoreBackupResult {
                    ok: true,
                    session: None,
                })
            }
            RestoreTarget::SaveAs => {
                let picked = self
                    .bridge
                    .create_save_file(&entry.original_name, entry.format.mime())
                    .map_err(map_fs_error)?;
                self.bridge
                    .write_uri_bytes_atomic(&picked.uri, &bytes)
                    .map_err(map_fs_error)?;
                let session = self.activate_picked(picked, true)?;
                Ok(RestoreBackupResult {
                    ok: true,
                    session: Some(session),
                })
            }
        }
    }

    pub fn hwp_backup_delete(&self, backup_id: &str) -> MobileResult<()> {
        self.backups.delete(backup_id)
    }

    pub fn get_app_prefs(&self) -> MobileResult<MobileAppPrefs> {
        let prefs = self.prefs.load()?;
        let _ = self.bridge.set_app_theme(&prefs.theme);
        Ok(prefs)
    }

    pub fn set_app_prefs(&self, patch: MobileAppPrefsPatch) -> MobileResult<MobileAppPrefs> {
        let prefs = self.prefs.update(patch)?;
        let _ = self.bridge.set_app_theme(&prefs.theme);
        Ok(prefs)
    }

    // Track T6 home helpers (used by `home::HomeService`).

    pub(crate) fn bridge(&self) -> &Arc<dyn NativeFileBridge> {
        &self.bridge
    }

    pub(crate) fn recent_store(&self) -> &RecentStore {
        &self.recent
    }

    pub(crate) fn recovery_store(&self) -> &RecoveryStore {
        &self.recovery
    }

    pub(crate) fn backup_store(&self) -> &HwpBackupStore {
        &self.backups
    }

    pub(crate) fn folder_store(&self) -> &home::FolderStore {
        &self.folders
    }

    pub(crate) fn favorite_store(&self) -> &home::FavoriteStore {
        &self.favorites
    }

    /// Whether the open gate lets `format` through (`true` before the WebView sets the list).
    pub(crate) fn is_openable_format(&self, format: MobileDocFormat) -> bool {
        self.openable
            .lock()
            .unwrap()
            .as_ref()
            .is_none_or(|formats| formats.contains(&format))
    }

    /// Moves everything keyed by a renamed document (recent and favorite rows, the recovery
    /// copy, HWP backups, saved reader positions, the AI conversation, and active/pending sessions) to its new
    /// location. Returns the new docKey.
    pub(crate) fn rekey_document(
        &self,
        old_key: &str,
        old_uri: &str,
        new_uri: &str,
        new_name: &str,
    ) -> MobileResult<String> {
        let new_key = persistent_doc_key(new_uri);
        self.recent.rekey(old_key, old_uri, &new_key, new_uri, new_name)?;
        self.favorites.rekey(old_key, old_uri, &new_key, new_uri, new_name)?;
        self.recovery.rekey(old_key, &new_key, new_name)?;
        self.backups
            .rekey(old_key, old_uri, &new_key, new_uri, new_name)?;
        self.readers.rekey(old_key, &new_key)?;
        // a conversation that stays behind is only not found; the rename itself went through
        let _ = self.chats.rekey(old_key, &new_key);
        {
            let mut keys = self.backed_up_keys.lock().unwrap();
            if keys.remove(old_key) {
                keys.insert(new_key.clone());
            }
        }
        let mut guard = self.sessions.lock().unwrap();
        let slots = &mut *guard;
        let format = MobileDocFormat::from_name(new_name);
        for slot in [slots.active.as_mut(), slots.pending.as_mut()]
            .into_iter()
            .flatten()
        {
            if slot.uri.as_deref() == Some(old_uri) {
                slot.uri = Some(new_uri.to_string());
                slot.session.doc_key = new_key.clone();
                slot.session.name = new_name.to_string();
                slot.session.ext = format.ext().to_string();
                slot.session.format = format;
                slot.session.uri_hint = Some(new_name.to_string());
            }
        }
        Ok(new_key)
    }

    /// `set_app_prefs` with the home fields (track T6) in the same write.
    pub fn set_app_prefs_with_home(
        &self,
        patch: MobileAppPrefsPatch,
        home: MobileHomePrefsPatch,
    ) -> MobileResult<MobileAppPrefs> {
        let prefs = self.prefs.update_with_home(patch, home)?;
        let _ = self.bridge.set_app_theme(&prefs.theme);
        Ok(prefs)
    }
}
