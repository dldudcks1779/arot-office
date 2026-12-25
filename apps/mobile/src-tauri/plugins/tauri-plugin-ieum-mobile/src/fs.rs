use crate::app_update::PlayUpdateStatus;
use crate::input_access::InputAccess;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Metadata returned when a native OS picker or incoming intent supplies a document URI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedFile {
    pub uri: String,
    pub name: String,
    pub writable: bool,
    pub ephemeral: bool,
}

/// Failure category returned by the OS file/share bridge.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeFsErrorKind {
    UserCancelled,
    PermissionDenied,
    ReadOnlyUri,
    IoError,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NativeFsError {
    pub kind: NativeFsErrorKind,
    pub detail: String,
}

impl NativeFsError {
    pub fn new(kind: NativeFsErrorKind, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
        }
    }
}

/// Where received files are copied, relative to the app cache directory
/// (`<cache>/ieum-tmp/home/incoming/<batchId>/<name>`).
pub const INCOMING_RELATIVE_DIR: &str = "ieum-tmp/home/incoming";

/// Where documents are copied while being read or written, relative to the app cache directory.
/// A copy of the original stays here only when a failed write could not be undone.
pub const WRITE_WORK_RELATIVE_DIR: &str = "ieum-tmp/home/write";
pub const SAF_RECOVERY_DIR: &str = "recovery";

/// Where PDF print jobs are staged before being handed to the OS print spooler.
pub const PRINT_WORK_RELATIVE_DIR: &str = "ieum-tmp/print";

/// Where cached document thumbnails are stored, relative to the app cache directory.
pub const THUMBS_RELATIVE_DIR: &str = "ieum-tmp/thumbs";

/// Where temporary document copies for multi-document search are staged, relative to the app cache directory.
pub const SEARCH_WORK_RELATIVE_DIR: &str = "ieum-tmp/search";

/// A folder the user linked through the system folder picker. `uri` is the Android tree URI
/// (with a persisted read/write grant) or the base64 iOS security-scoped bookmark.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedFolder {
    pub uri: String,
    pub name: String,
}

/// Whether the long-lived grant on a linked folder still works.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FolderGrantState {
    /// The grant is held and the folder can be read.
    Alive,
    /// The OS no longer holds the grant (released, cleared, or revoked).
    Revoked,
    /// The grant may be held, but the folder itself is gone (moved or deleted).
    Missing,
}

/// One child of a linked folder (or of a sub folder inside it).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeFolderEntry {
    /// Document location under the folder grant: an Android tree document URI or an iOS
    /// `ieum-tree:` token. Accepted by `open_persistent_uri`, `read_uri_bytes`,
    /// `write_uri_bytes_atomic`, and the rename/copy/delete/share methods. Never shown on screen.
    pub uri: String,
    pub name: String,
    pub is_dir: bool,
    /// MIME type reported by the OS; `None` for folders and when unknown.
    #[serde(default)]
    pub mime: Option<String>,
    #[serde(default)]
    pub size_bytes: Option<u64>,
    /// Last modification time in milliseconds since the Unix epoch.
    #[serde(default)]
    pub modified_ms: Option<i64>,
}

/// One file discovered during a recursive linked-folder walk for document search.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeWalkedFile {
    /// Document location under the folder grant (Android tree document URI or iOS `ieum-tree:` token).
    pub uri: String,
    pub name: String,
    /// Relative sub-folder path below the walked root (`Sub/Nested`, or `""` at the walked root).
    #[serde(default)]
    pub relative_path: String,
    #[serde(default)]
    pub size_bytes: Option<u64>,
    #[serde(default)]
    pub modified_ms: Option<i64>,
    /// True when an iCloud Drive item is not downloaded locally and must be skipped without downloading.
    #[serde(default)]
    pub cloud_only: bool,
}

/// Extracted text for one PDF page returned by a native OS PDF framework (iOS PDFKit).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativePdfPageText {
    /// 1-based page number.
    pub page: u32,
    pub text: String,
}

/// Native PDF text extraction outcome (iOS PDFKit).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativePdfTextResult {
    /// `"ok"`, `"encrypted"`, `"corrupt"`, or `"unsupported"`.
    pub status: String,
    #[serde(default)]
    pub page_count: u32,
    #[serde(default)]
    pub pages: Vec<NativePdfPageText>,
}

/// Whether this device can hold whole-device document access (Android 11+ "All files access",
/// decision 0218) and whether the person has turned it on. Other platforms answer
/// `{ supported: false, granted: false }`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceDocsAccess {
    #[serde(default)]
    pub supported: bool,
    #[serde(default)]
    pub granted: bool,
}

impl DeviceDocsAccess {
    pub const UNSUPPORTED: Self = Self {
        supported: false,
        granted: false,
    };
}

/// Prefix of the shared-storage media index locations `list_device_docs` returns.
pub const DEVICE_DOC_URI_PREFIX: &str = "content://media/";

/// One document on the device's shared storage, found through the media index.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDeviceDoc {
    /// Media index location (`content://media/...`). Accepted by `open_persistent_uri` while
    /// the access is on. Never shown on screen.
    pub uri: String,
    pub name: String,
    #[serde(default)]
    pub size_bytes: Option<u64>,
    /// Last modification time in milliseconds since the Unix epoch.
    #[serde(default)]
    pub modified_ms: Option<i64>,
    /// Folder path below the storage root (`Download/`, `Documents/Work/`), if known.
    #[serde(default)]
    pub relative_path: Option<String>,
}

/// One received file, already copied into the app cache.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeIncomingFile {
    /// Display name (sanitized, unique inside its batch).
    pub name: String,
    pub mime: String,
    /// Absolute path of the copy: `<cache>/ieum-tmp/home/incoming/<batchId>/<name>`.
    pub path: PathBuf,
    pub size_bytes: u64,
}

/// Files received together (several files, or one picture) through the OS share sheet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeIncomingBatch {
    pub id: String,
    pub files: Vec<NativeIncomingFile>,
}

/// App directories the native side writes into.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDirs {
    /// The app cache directory (Android `Context.cacheDir`, iOS Caches).
    pub cache_dir: PathBuf,
    /// Where share-out temporary copies are written (Android `<cache>/shared`,
    /// iOS `<tmp>/share-out`).
    pub share_temp_dir: PathBuf,
}

/// Failure category of the home-screen file operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeHomeErrorKind {
    /// The user closed a system picker without choosing.
    UserCancelled,
    /// The folder grant (or the document grant) is gone.
    PermissionDenied,
    /// The OS or the storage provider refuses this operation here: no parent folder grant
    /// (the document is not under a linked folder) or the provider does not support it.
    NotSupportedHere,
    /// Another document or folder with the same name (ignoring letter case) is in the folder.
    NameTaken,
    /// The document, sub folder, or file is not there.
    NotFound,
    /// Bad argument: empty name, name with `/` or `\`, non-https URL, empty list.
    InvalidArgument,
    IoError,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NativeHomeError {
    pub kind: NativeHomeErrorKind,
    pub detail: String,
}

impl NativeHomeError {
    pub fn new(kind: NativeHomeErrorKind, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
        }
    }
}

impl From<NativeFsError> for NativeHomeError {
    fn from(err: NativeFsError) -> Self {
        let kind = match err.kind {
            NativeFsErrorKind::UserCancelled => NativeHomeErrorKind::UserCancelled,
            NativeFsErrorKind::PermissionDenied => NativeHomeErrorKind::PermissionDenied,
            NativeFsErrorKind::ReadOnlyUri => NativeHomeErrorKind::NotSupportedHere,
            NativeFsErrorKind::IoError => NativeHomeErrorKind::IoError,
        };
        Self::new(kind, err.detail)
    }
}

/// True for an absolute `https://` URL with a host and no whitespace, control characters,
/// or user info.
pub fn is_https_url(url: &str) -> bool {
    let Some(scheme) = url.get(..8) else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("https://") {
        return false;
    }
    if url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    let rest = &url[8..];
    let authority = &rest[..rest.find(['/', '?', '#']).unwrap_or(rest.len())];
    !authority.is_empty() && !authority.contains('@') && !authority.starts_with(':')
}

/// True for an absolute `https://`, `http://` (with a host and no user info), or `mailto:` URL
/// with no whitespace or control characters. Everything else is refused by `open_external_url`.
pub fn is_openable_external_url(url: &str) -> bool {
    if url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    if is_https_url(url) {
        return true;
    }
    if let Some(scheme) = url.get(..7)
        && scheme.eq_ignore_ascii_case("http://")
    {
        let rest = &url[7..];
        let authority = &rest[..rest.find(['/', '?', '#']).unwrap_or(rest.len())];
        return !authority.is_empty() && !authority.contains('@') && !authority.starts_with(':');
    }
    if let Some(scheme) = url.get(..7)
        && scheme.eq_ignore_ascii_case("mailto:")
    {
        let rest = &url[7..];
        return !rest.is_empty();
    }
    false
}

/// True when `name` can be a document name: not blank, no path separators, not `.`/`..`,
/// no control characters.
pub fn is_valid_document_name(name: &str) -> bool {
    let trimmed = name.trim();
    !trimmed.is_empty()
        && trimmed != "."
        && trimmed != ".."
        && !name.contains(['/', '\\'])
        && !name.chars().any(|c| c.is_control())
}

/// Platform bridge for OS document pickers, persistent URI/bookmark storage, atomic writes, and sharing.
pub trait NativeFileBridge: Send + Sync {
    fn clipboard_text(&self, _text: Option<&str>) -> Result<String, String> {
        Err("System clipboard is unavailable".to_owned())
    }

    fn pick_open_file(&self, exts: &[String]) -> Result<PickedFile, NativeFsError>;
    fn create_save_file(
        &self,
        suggested_name: &str,
        mime: &str,
    ) -> Result<PickedFile, NativeFsError>;
    /// Reopens a document through a grant the app still holds: its own persisted grant, or
    /// the grant of a linked folder it lives under (a `NativeFolderEntry::uri`).
    fn open_persistent_uri(&self, uri: &str) -> Result<PickedFile, NativeFsError>;
    fn read_uri_bytes(&self, uri: &str) -> Result<Vec<u8>, NativeFsError>;
    /// Returns `None` when the file exceeds the input cap. The mobile implementation limits
    /// the stream before buffering it. In-memory test bridges already hold the source bytes.
    fn read_uri_bytes_bounded(&self, uri: &str, max_bytes: usize) -> Result<Option<Vec<u8>>, NativeFsError> {
        let bytes = self.read_uri_bytes(uri)?;
        Ok((bytes.len() <= max_bytes).then_some(bytes))
    }
    fn write_uri_bytes_atomic(&self, uri: &str, bytes: &[u8]) -> Result<(), NativeFsError>;
    fn share_file_bytes(
        &self,
        suggested_name: &str,
        mime: &str,
        bytes: &[u8],
    ) -> Result<(), NativeFsError>;
    /// Streams the document at `uri` into the local file `dest` (replaced if it exists) and
    /// returns its size. The bytes never travel as one string argument, so size is no limit.
    fn copy_uri_to_file(&self, uri: &str, dest: &Path) -> Result<u64, NativeFsError>;
    /// Streams the local file `src` over the document at `uri` (truncate, then write) and
    /// returns the bytes written. On its own a failure can leave the document cut short: write
    /// through `write_uri_from_file`, which keeps a copy of the original and puts it back.
    fn stream_file_to_uri(&self, uri: &str, src: &Path) -> Result<u64, NativeFsError>;
    /// Pops the oldest single document received through VIEW/SEND (or iOS open-in). Several
    /// files and pictures never land here; they arrive through `take_incoming_batch`.
    fn take_pending_open_intent(&self) -> Option<PickedFile>;

    /// Queues an incoming document URL received via platform lifecycle events (e.g. iOS
    /// `RunEvent::Opened`). Returns `true` when queued.
    fn enqueue_incoming_url(&self, _url: &str, _open_in_place: bool) -> bool {
        false
    }

    /// Opens the system folder picker and keeps a long-lived read/write grant on the chosen
    /// folder (Android tree URI permission, iOS security-scoped bookmark). Cancel is
    /// `UserCancelled`. No OS permission dialog is shown.
    fn pick_folder(&self) -> Result<PickedFolder, NativeHomeError>;
    /// Gives back the long-lived grant on a linked folder. Unknown or already released
    /// folders are not an error.
    fn release_folder(&self, folder_uri: &str) -> Result<(), NativeHomeError>;
    /// Reports whether a linked folder's grant still works. Never shows a dialog; a failed
    /// native call counts as `Revoked`.
    fn check_folder_grant(&self, folder_uri: &str) -> FolderGrantState;
    /// Like `check_folder_grant`, and also returns a refreshed bookmark/URI when the OS renewed a
    /// stale bookmark (iOS). Platforms without stale bookmarks return `(state, None)`.
    fn check_folder_grant_with_refresh(
        &self,
        folder_uri: &str,
    ) -> (FolderGrantState, Option<String>) {
        (self.check_folder_grant(folder_uri), None)
    }
    /// Lists the children of a linked folder, or of the sub folder reached by following
    /// `sub_path` (folder names from the linked folder down). Order is unspecified.
    /// A lost grant is `PermissionDenied`; a missing sub folder is `NotFound`.
    fn list_folder(
        &self,
        folder_uri: &str,
        sub_path: &[String],
    ) -> Result<Vec<NativeFolderEntry>, NativeHomeError>;
    /// Renames a document under a linked folder to `new_name` (full name, extension included)
    /// and returns its new location. The bytes are untouched. Refusals: `InvalidArgument`
    /// (bad name), `NameTaken`, `NotSupportedHere` (not under a linked folder, or the provider
    /// cannot rename), `PermissionDenied` (folder grant lost), `NotFound`.
    fn rename_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError>;
    /// Creates `new_name` next to a document under a linked folder, copies the bytes as they
    /// are, and returns the copy's location. Same refusals as `rename_document`; on
    /// `NameTaken` the caller picks another name.
    fn copy_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError>;
    /// Deletes a document with a writable SAF document or tree grant on Android.
    /// On iOS, moves a document under a linked folder to the Files trash.
    fn delete_document(&self, uri: &str) -> Result<(), NativeHomeError>;
    /// Opens the OS share sheet with every file as it is (no conversion). Each item is a
    /// document location the app holds a grant for, or an absolute path inside the app cache
    /// (a received file). An empty list is `InvalidArgument`; an unknown item is `NotFound`.
    fn share_files(&self, uris: &[String]) -> Result<(), NativeHomeError>;
    /// Pops the oldest batch of received files (Android SEND_MULTIPLE, or SEND of a picture),
    /// already copied into `<cache>/ieum-tmp/home/incoming/<batchId>/`.
    fn take_incoming_batch(&self) -> Option<NativeIncomingBatch>;
    /// Keeps the screen from turning off (`true`) or lets it sleep again (`false`).
    fn set_keep_screen_on(&self, on: bool) -> Result<(), NativeHomeError>;
    /// Syncs the user's app theme preference (`"system" | "light" | "dark"`) to native window chrome.
    fn set_app_theme(&self, _theme: &str) -> Result<(), NativeHomeError> {
        Ok(())
    }
    /// Reads whether a screen reader is on and an external keyboard is attached, right now.
    /// Needs no permission and never fails: what cannot be read is unknown.
    fn input_access(&self) -> InputAccess {
        InputAccess::UNKNOWN
    }
    /// Android: whether Google Play has a newer version of this app. Never fails.
    fn play_update_status(&self) -> PlayUpdateStatus {
        PlayUpdateStatus::UNKNOWN
    }
    /// Android: shows Google Play's full-screen update for this app.
    fn start_play_update(&self) -> Result<(), NativeHomeError> {
        Err(NativeHomeError::new(
            NativeHomeErrorKind::NotSupportedHere,
            "no store update on this platform",
        ))
    }
    /// iOS: the device's App Store region (two letters, e.g. `KR`), or `None`.
    fn store_region(&self) -> Option<String> {
        None
    }
    /// Opens an `https://` URL in the system browser. Anything else is `InvalidArgument`.
    fn open_external_url(&self, url: &str) -> Result<(), NativeHomeError>;
    /// The app cache directory and the share-out temporary copy directory.
    fn native_dirs(&self) -> Result<NativeDirs, NativeHomeError>;

    /// Opens the OS print sheet for a staged PDF file at `path`. Implementations delete `path`
    /// once the OS print spooler finishes reading it.
    fn print_pdf_from_path(&self, _path: &Path, _job_name: &str) -> Result<(), NativeFsError> {
        Err(NativeFsError::new(
            NativeFsErrorKind::IoError,
            "printing is not supported on this platform",
        ))
    }

    /// Shares a staged file directly from disk without reloading its bytes into Rust memory.
    /// The default falls back to reading `path` and calling `share_file_bytes`.
    fn share_file_from_path(
        &self,
        path: &Path,
        suggested_name: &str,
        mime: &str,
    ) -> Result<(), NativeFsError> {
        let bytes = std::fs::read(path)
            .map_err(|e| NativeFsError::new(NativeFsErrorKind::IoError, e.to_string()))?;
        self.share_file_bytes(suggested_name, mime, &bytes)
    }

    /// Renders page 0 of a local PDF file at `src_path` to a PNG at `dest_png_path`, scaled so
    /// the longer edge does not exceed `max_px`. Returns `Ok(false)` when unsupported or locked.
    fn render_pdf_thumbnail(
        &self,
        _src_path: &Path,
        _dest_png_path: &Path,
        _max_px: u32,
    ) -> Result<bool, NativeFsError> {
        Ok(false)
    }

    /// Whether whole-device document access can be turned on here, and whether it is on.
    /// Never shows anything.
    fn device_docs_access(&self) -> DeviceDocsAccess {
        DeviceDocsAccess::UNSUPPORTED
    }

    /// Opens the system page where the person turns whole-device document access on for this
    /// app, and answers with the state after they come back. Unsupported platforms answer
    /// unsupported without opening anything.
    fn request_device_docs_access(&self) -> DeviceDocsAccess {
        DeviceDocsAccess::UNSUPPORTED
    }

    /// Lists every document on shared storage whose extension is in `exts` (lower case, no dot),
    /// skipping trashed, pending, and app-private (`Android/data`, `Android/obb`) items. Order is
    /// unspecified. Access turned off is `PermissionDenied`; unsupported platforms answer empty.
    fn list_device_docs(&self, _exts: &[String]) -> Result<Vec<NativeDeviceDoc>, NativeHomeError> {
        Ok(Vec::new())
    }

    /// Recursively walks a linked folder (or sub-folder reached via `sub_path`) and returns every
    /// matching document file whose extension is in `exts` (lower case, no dot; empty matches all).
    /// Skips hidden dot-entries, prevents cycles, and never triggers cloud downloads.
    fn walk_folder_tree(
        &self,
        folder_uri: &str,
        sub_path: &[String],
        exts: &[String],
    ) -> Result<Vec<NativeWalkedFile>, NativeHomeError> {
        const MAX_DEPTH: usize = 64;
        let wanted: BTreeSet<String> = exts
            .iter()
            .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
            .filter(|e| !e.is_empty())
            .collect();
        let mut queue: VecDeque<(Vec<String>, String, usize)> = VecDeque::new();
        queue.push_back((sub_path.to_vec(), String::new(), 0));
        let mut visited: BTreeSet<String> = BTreeSet::new();
        let mut out = Vec::new();
        let mut is_root = true;

        while let Some((cur_sub, rel_dir, depth)) = queue.pop_front() {
            let entries = match self.list_folder(folder_uri, &cur_sub) {
                Ok(e) => e,
                Err(err) if is_root => return Err(err),
                Err(_) => continue,
            };
            is_root = false;
            for entry in entries {
                if entry.name.starts_with('.') {
                    continue;
                }
                if entry.is_dir {
                    if depth < MAX_DEPTH && visited.insert(entry.uri.clone()) {
                        let mut next_sub = cur_sub.clone();
                        next_sub.push(entry.name.clone());
                        let next_rel = if rel_dir.is_empty() {
                            entry.name.clone()
                        } else {
                            format!("{rel_dir}/{}", entry.name)
                        };
                        queue.push_back((next_sub, next_rel, depth + 1));
                    }
                    continue;
                }
                if !wanted.is_empty() {
                    let matched = entry
                        .name
                        .rsplit_once('.')
                        .is_some_and(|(stem, ext)| {
                            !stem.is_empty() && wanted.contains(&ext.to_ascii_lowercase())
                        });
                    if !matched {
                        continue;
                    }
                }
                out.push(NativeWalkedFile {
                    uri: entry.uri,
                    name: entry.name,
                    relative_path: rel_dir.clone(),
                    size_bytes: entry.size_bytes,
                    modified_ms: entry.modified_ms,
                    cloud_only: false,
                });
            }
        }
        Ok(out)
    }

    /// Extracts text page-by-page from a local PDF file using a native OS framework (iOS PDFKit).
    /// Returns `Ok(None)` on platforms without native PDF text extraction (Android uses the WebView
    /// pdfium worker instead).
    fn extract_pdf_pages(&self, _src_path: &Path) -> Result<Option<NativePdfTextResult>, NativeFsError> {
        Ok(None)
    }

    /// Marks a local file or directory as excluded from OS cloud backups (iOS `isExcludedFromBackup`).
    /// No-op on platforms where backup exclusion is handled by manifest rules or not applicable.
    fn exclude_from_backup(&self, _path: &Path) -> Result<(), NativeFsError> {
        Ok(())
    }
}

/// Synthetic document entry for host tests and desktop development builds.
#[derive(Debug, Clone)]
pub struct MockPickedDoc {
    pub uri: String,
    pub name: String,
    pub bytes: Vec<u8>,
    pub writable: bool,
    pub ephemeral: bool,
}

/// Synthetic received file for `HostFileBridge::enqueue_incoming_batch`.
#[derive(Debug, Clone)]
pub struct MockIncomingFile {
    pub name: String,
    pub mime: String,
    pub bytes: Vec<u8>,
}

/// One file handed to the host share sheet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SharedFile {
    pub name: String,
    pub mime: String,
    pub bytes: Vec<u8>,
}

/// A folder tree on the simulated device. Children live at `<tree uri>/<relative path>`.
struct HostTree {
    name: String,
    granted: bool,
    missing: bool,
    ops_supported: bool,
}

#[derive(Default)]
struct HostFileMeta {
    mime: Option<String>,
    modified_ms: Option<i64>,
}

#[derive(Default)]
struct HostFsState {
    files: BTreeMap<String, MockPickedDoc>,
    revoked_uris: BTreeMap<String, bool>,
    refreshed_uris: BTreeMap<String, String>,
    refreshed_folder_uris: BTreeMap<String, String>,
    next_pick_open: Option<MockPickedDoc>,
    next_save_as_uri: Option<String>,
    pending_intents: VecDeque<MockPickedDoc>,
    last_shared: Option<(String, String, Vec<u8>)>,
    trees: BTreeMap<String, HostTree>,
    tree_dirs: BTreeSet<String>,
    file_meta: BTreeMap<String, HostFileMeta>,
    next_pick_folder: Option<String>,
    incoming_batches: VecDeque<NativeIncomingBatch>,
    incoming_counter: u64,
    /// MIME type of every received copy, kept after its batch is taken.
    incoming_mimes: BTreeMap<PathBuf, String>,
    keep_screen_on: bool,
    app_theme: String,
    input_access: InputAccess,
    play_update: PlayUpdateStatus,
    play_updates_started: usize,
    store_region: Option<String>,
    opened_urls: Vec<String>,
    last_shared_files: Vec<SharedFile>,
    cache_dir: Option<PathBuf>,
    data_dir: Option<PathBuf>,
    /// After so many more calls that copy or write a document, and so many bytes into that one.
    dies: Option<(usize, usize)>,
    stalled: BTreeSet<String>,
    stream_plans: VecDeque<StreamPlan>,
    stream_count: usize,
    printed_pdfs: Vec<(String, Vec<u8>)>,
    pdf_thumb_stub: Option<Vec<u8>>,
    pdf_thumb_calls: usize,
    device_access: DeviceDocsAccess,
    /// What `request_device_docs_access` turns `granted` into (the person's choice).
    device_grant_on_request: bool,
    device_requests: usize,
    device_docs: Vec<NativeDeviceDoc>,
    cloud_only_uris: BTreeSet<String>,
    pdf_text_stubs: BTreeMap<Vec<u8>, NativePdfTextResult>,
    backup_excluded_paths: Vec<PathBuf>,
}

/// What the next `HostFileBridge::stream_file_to_uri` calls do (test hooks).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum StreamPlan {
    #[default]
    Normal,
    /// Truncate, write this many bytes, then fail.
    FailAfter(usize),
    /// Write different bytes but report success.
    Corrupt,
}

/// Where the copies of voice notes lie in the app's data, and what they are called. Besides the app's
/// cache the plugins of both phones copy documents to and from here only (`NoteCopies.kt`,
/// `AppLocalPath.swift`).
pub const NOTE_COPIES: (&str, &str) = ("voice/open", "voicenote");

impl HostFsState {
    /// What a phone refuses has to be refused here as well, or no test would show it.
    fn own_file(&self, path: &Path) -> Result<(), NativeFsError> {
        let Some(data) = &self.data_dir else {
            return Ok(());
        };
        let (folder, extension) = NOTE_COPIES;
        let plain = !path.components().any(|c| matches!(c, std::path::Component::ParentDir));
        let is_copy = path.parent() == Some(data.join(folder).as_path())
            && path.extension().is_some_and(|e| e == extension);
        if plain && (is_copy || path.starts_with(self.cache_dir())) {
            return Ok(());
        }
        let why = "INVALID_ARGUMENT: the file must be in the app's own directories";
        Err(NativeFsError::new(NativeFsErrorKind::IoError, why))
    }

    /// Whether the app dies in this call.
    fn dies_now(&mut self) -> Option<usize> {
        let (calls, bytes) = self.dies?;
        self.dies = calls.checked_sub(1).map(|calls| (calls, bytes));
        (calls == 0).then_some(bytes)
    }

    /// The linked-folder tree a document location lives under, if any.
    fn tree_of(&self, uri: &str) -> Option<String> {
        self.trees
            .keys()
            .find(|tree| {
                uri.len() > tree.len() + 1
                    && uri.starts_with(tree.as_str())
                    && uri.as_bytes()[tree.len()] == b'/'
            })
            .cloned()
    }

    fn tree_access(&self, tree_uri: &str) -> Result<(), NativeHomeError> {
        match self.trees.get(tree_uri) {
            Some(tree) if tree.granted && !tree.missing => Ok(()),
            _ => Err(NativeHomeError::new(
                NativeHomeErrorKind::PermissionDenied,
                "folder grant lost",
            )),
        }
    }

    /// Fails with `PermissionDenied` when `uri` is under a linked folder whose grant is gone.
    fn check_tree_for_fs(&self, uri: &str) -> Result<(), NativeFsError> {
        match self.tree_of(uri) {
            Some(tree) => self
                .tree_access(&tree)
                .map_err(|e| NativeFsError::new(NativeFsErrorKind::PermissionDenied, e.detail)),
            None => Ok(()),
        }
    }

    /// Checks that `uri` is an existing document under a linked folder whose grant works and
    /// whose provider supports rename/copy/delete.
    fn check_home_doc(&self, uri: &str) -> Result<(), NativeHomeError> {
        let Some(tree) = self.tree_of(uri) else {
            return Err(if self.files.contains_key(uri) {
                NativeHomeError::new(
                    NativeHomeErrorKind::NotSupportedHere,
                    "document is not under a linked folder",
                )
            } else {
                NativeHomeError::new(NativeHomeErrorKind::NotFound, "unknown document")
            });
        };
        self.tree_access(&tree)?;
        if !self.files.contains_key(uri) {
            return Err(NativeHomeError::new(
                NativeHomeErrorKind::NotFound,
                "document missing",
            ));
        }
        if !self.trees.get(&tree).is_some_and(|t| t.ops_supported) {
            return Err(NativeHomeError::new(
                NativeHomeErrorKind::NotSupportedHere,
                "storage provider refuses this operation",
            ));
        }
        Ok(())
    }

    /// The location `new_name` would take next to `uri`, refusing bad or taken names.
    fn sibling_uri(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
        if !is_valid_document_name(new_name) {
            return Err(NativeHomeError::new(
                NativeHomeErrorKind::InvalidArgument,
                "invalid document name",
            ));
        }
        let parent = uri.rsplit_once('/').map(|(p, _)| p).unwrap_or("");
        let candidate = format!("{parent}/{new_name}");
        let folded = candidate.to_lowercase();
        let taken = self
            .files
            .keys()
            .chain(self.tree_dirs.iter())
            .any(|k| k != uri && k.to_lowercase() == folded);
        if taken {
            return Err(NativeHomeError::new(
                NativeHomeErrorKind::NameTaken,
                "name already used in this folder",
            ));
        }
        Ok(candidate)
    }

    fn cache_dir(&self) -> PathBuf {
        self.cache_dir
            .clone()
            .unwrap_or_else(|| std::env::temp_dir().join("ieum-host-file-bridge"))
    }
}

/// Makes a received file name safe and unique (ignoring letter case) inside its batch:
/// path separators and control characters become `_`, duplicates get ` (2)`, ` (3)`, ...
fn unique_incoming_name(raw: &str, taken: &mut Vec<String>) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c == '/' || c == '\\' || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let cleaned = cleaned.trim();
    let base = if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        "file".to_string()
    } else {
        cleaned.to_string()
    };
    let (stem, ext) = match base.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem.to_string(), format!(".{ext}")),
        _ => (base.clone(), String::new()),
    };
    let mut name = base.clone();
    let mut n = 2;
    while taken.iter().any(|t| t.to_lowercase() == name.to_lowercase()) {
        name = format!("{stem} ({n}){ext}");
        n += 1;
    }
    taken.push(name.clone());
    name
}

/// In-memory host bridge used by cargo tests and desktop preview runs.
pub struct HostFileBridge {
    state: Mutex<HostFsState>,
}

impl Default for HostFileBridge {
    fn default() -> Self {
        Self::new()
    }
}

impl HostFileBridge {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(HostFsState::default()),
        }
    }

    pub fn set_next_pick_open(&self, doc: MockPickedDoc) {
        let mut guard = self.state.lock().unwrap();
        guard.files.insert(doc.uri.clone(), doc.clone());
        guard.revoked_uris.remove(&doc.uri);
        guard.next_pick_open = Some(doc);
    }

    pub fn set_next_save_as_uri(&self, uri: impl Into<String>) {
        let mut guard = self.state.lock().unwrap();
        guard.next_save_as_uri = Some(uri.into());
    }

    pub fn enqueue_open_intent(&self, doc: MockPickedDoc) {
        let mut guard = self.state.lock().unwrap();
        guard.files.insert(doc.uri.clone(), doc.clone());
        guard.revoked_uris.remove(&doc.uri);
        guard.pending_intents.push_back(doc);
    }

    pub fn revoke_uri(&self, uri: &str) {
        let mut guard = self.state.lock().unwrap();
        guard.revoked_uris.insert(uri.to_string(), true);
    }

    /// Simulates iOS resolving a stale document bookmark and minting a fresh replacement URI.
    pub fn set_refreshed_uri(&self, old_uri: &str, fresh_uri: &str) {
        let mut guard = self.state.lock().unwrap();
        if let Some(mut doc) = guard.files.get(old_uri).cloned() {
            doc.uri = fresh_uri.to_string();
            guard.files.insert(fresh_uri.to_string(), doc);
        }
        guard.revoked_uris.remove(fresh_uri);
        guard
            .refreshed_uris
            .insert(old_uri.to_string(), fresh_uri.to_string());
    }

    /// Simulates iOS resolving a stale folder bookmark and minting a fresh replacement URI.
    pub fn set_refreshed_folder_uri(&self, old_uri: &str, fresh_uri: &str) {
        let mut guard = self.state.lock().unwrap();
        guard
            .refreshed_folder_uris
            .insert(old_uri.to_string(), fresh_uri.to_string());
    }

    /// Registers a mock file under an arbitrary token URI (such as iOS `ieum-tree:` tokens).
    pub fn register_tree_token_file(&self, token_uri: &str, name: &str, bytes: &[u8]) {
        let mut guard = self.state.lock().unwrap();
        guard.files.insert(
            token_uri.to_string(),
            MockPickedDoc {
                uri: token_uri.to_string(),
                name: name.to_string(),
                bytes: bytes.to_vec(),
                writable: true,
                ephemeral: false,
            },
        );
    }

    /// Marks an existing simulated folder tree as granted without going through `pick_folder`.
    pub fn grant_tree_for_test(&self, tree_uri: &str) {
        let mut guard = self.state.lock().unwrap();
        if let Some(tree) = guard.trees.get_mut(tree_uri) {
            tree.granted = true;
            tree.missing = false;
        }
    }

    fn plan_stream(&self, index: usize, plan: StreamPlan) {
        let mut guard = self.state.lock().unwrap();
        while guard.stream_plans.len() <= index {
            guard.stream_plans.push_back(StreamPlan::Normal);
        }
        guard.stream_plans[index] = plan;
    }

    /// The next `stream_file_to_uri` truncates the document, writes `bytes` bytes, then fails.
    pub fn fail_next_stream_after(&self, bytes: usize) {
        self.plan_stream(0, StreamPlan::FailAfter(bytes));
    }

    /// The `stream_file_to_uri` after the next one fails the same way (e.g. the restore).
    pub fn fail_stream_after_next(&self, bytes: usize) {
        self.plan_stream(1, StreamPlan::FailAfter(bytes));
    }

    /// The next `stream_file_to_uri` writes different bytes but reports success.
    pub fn corrupt_next_stream(&self) {
        self.plan_stream(0, StreamPlan::Corrupt);
    }

    /// How many times `stream_file_to_uri` was called.
    pub fn stream_count(&self) -> usize {
        self.state.lock().unwrap().stream_count
    }

    pub fn read_stored_uri(&self, uri: &str) -> Option<Vec<u8>> {
        let guard = self.state.lock().unwrap();
        guard.files.get(uri).map(|d| d.bytes.clone())
    }

    pub fn last_shared_bytes(&self) -> Option<Vec<u8>> {
        let guard = self.state.lock().unwrap();
        guard.last_shared.as_ref().map(|(_, _, b)| b.clone())
    }

    pub fn last_shared_meta(&self) -> Option<(String, String, Vec<u8>)> {
        self.state.lock().unwrap().last_shared.clone()
    }

    /// Returns all `(job_name, pdf_bytes)` passed to `print_pdf_from_path`.
    pub fn printed_pdfs(&self) -> Vec<(String, Vec<u8>)> {
        self.state.lock().unwrap().printed_pdfs.clone()
    }

    /// Configures PNG bytes written by `render_pdf_thumbnail` in host tests.
    pub fn set_pdf_thumbnail_stub(&self, png: Option<Vec<u8>>) {
        self.state.lock().unwrap().pdf_thumb_stub = png;
    }

    pub fn pdf_thumbnail_calls(&self) -> usize {
        self.state.lock().unwrap().pdf_thumb_calls
    }

    /// Adds a folder tree to the simulated device (not linked yet; `pick_folder` grants it).
    pub fn add_tree(&self, tree_uri: &str, name: &str) {
        let mut guard = self.state.lock().unwrap();
        guard
            .trees
            .entry(tree_uri.to_string())
            .and_modify(|t| t.name = name.to_string())
            .or_insert_with(|| HostTree {
                name: name.to_string(),
                granted: false,
                missing: false,
                ops_supported: true,
            });
    }

    /// Adds a sub folder (and its parents) at `rel_path` (`a/b`) inside a tree.
    pub fn add_tree_dir(&self, tree_uri: &str, rel_path: &str) {
        let mut guard = self.state.lock().unwrap();
        let mut current = tree_uri.to_string();
        for part in rel_path.split('/').filter(|p| !p.is_empty()) {
            current = format!("{current}/{part}");
            guard.tree_dirs.insert(current.clone());
        }
    }

    /// Adds a document at `rel_path` (`a/b.hwp`) inside a tree, creating parent folders, and
    /// returns its location.
    pub fn add_tree_file(
        &self,
        tree_uri: &str,
        rel_path: &str,
        bytes: &[u8],
        mime: &str,
        modified_ms: i64,
    ) -> String {
        if let Some((dir, _)) = rel_path.rsplit_once('/') {
            self.add_tree_dir(tree_uri, dir);
        }
        let uri = format!("{tree_uri}/{rel_path}");
        let name = rel_path.rsplit('/').next().unwrap_or(rel_path).to_string();
        let mut guard = self.state.lock().unwrap();
        guard.files.insert(
            uri.clone(),
            MockPickedDoc {
                uri: uri.clone(),
                name,
                bytes: bytes.to_vec(),
                writable: true,
                ephemeral: false,
            },
        );
        guard.file_meta.insert(
            uri.clone(),
            HostFileMeta {
                mime: Some(mime.to_string()),
                modified_ms: Some(modified_ms),
            },
        );
        uri
    }

    /// The next `pick_folder` call returns (and grants) this tree; unknown trees are created
    /// with the last URI segment as their name.
    pub fn set_next_pick_folder(&self, tree_uri: impl Into<String>) {
        let mut guard = self.state.lock().unwrap();
        guard.next_pick_folder = Some(tree_uri.into());
    }

    /// Simulates the OS dropping a linked folder's grant.
    pub fn revoke_tree(&self, tree_uri: &str) {
        let mut guard = self.state.lock().unwrap();
        if let Some(tree) = guard.trees.get_mut(tree_uri) {
            tree.granted = false;
        }
    }

    /// Simulates a linked folder being moved or deleted outside the app.
    pub fn remove_tree(&self, tree_uri: &str) {
        let mut guard = self.state.lock().unwrap();
        if let Some(tree) = guard.trees.get_mut(tree_uri) {
            tree.missing = true;
        }
    }

    /// Simulates a storage provider that refuses rename, copy, and delete.
    pub fn set_tree_ops_supported(&self, tree_uri: &str, supported: bool) {
        let mut guard = self.state.lock().unwrap();
        if let Some(tree) = guard.trees.get_mut(tree_uri) {
            tree.ops_supported = supported;
        }
    }

    /// Whether the app currently holds the grant on a tree.
    pub fn is_tree_granted(&self, tree_uri: &str) -> bool {
        let guard = self.state.lock().unwrap();
        guard.trees.get(tree_uri).is_some_and(|t| t.granted)
    }

    /// The app's data. Once it is known, documents are copied only to and from where phones allow it.
    pub fn set_data_dir(&self, dir: impl AsRef<Path>) {
        self.state.lock().unwrap().data_dir = Some(dir.as_ref().to_path_buf());
    }

    /// The app dies (a panic) after `calls` more calls that copy or write a document. If that call is a
    /// write, `bytes` bytes of the new content are in the document, and nothing of the old one.
    pub fn die_after(&self, calls: usize, bytes: usize) {
        self.state.lock().unwrap().dies = Some((calls, bytes));
    }

    /// False: the app died, or was not told to.
    pub fn live_on(&self) -> bool {
        self.state.lock().unwrap().dies.take().is_some()
    }

    /// Copies of the document wait until it is let go, as of a cloud without a network.
    pub fn stall(&self, uri: &str, stalled: bool) {
        let mut guard = self.state.lock().unwrap();
        if stalled {
            guard.stalled.insert(uri.to_owned());
        } else {
            guard.stalled.remove(uri);
        }
    }

    /// Another app has written the document.
    pub fn change_document(&self, uri: &str, bytes: &[u8]) {
        self.state.lock().unwrap().files.get_mut(uri).unwrap().bytes = bytes.to_vec();
    }

    /// The document is there but takes nothing, as of a cloud that is full.
    pub fn set_writable(&self, uri: &str, writable: bool) {
        self.state.lock().unwrap().files.get_mut(uri).unwrap().writable = writable;
    }

    /// Sets the app cache directory used for received files and `native_dirs`.
    /// Default: `<system temp>/ieum-host-file-bridge`.
    pub fn set_cache_dir(&self, dir: impl AsRef<Path>) {
        let mut guard = self.state.lock().unwrap();
        guard.cache_dir = Some(dir.as_ref().to_path_buf());
    }

    /// Simulates receiving several files (or one picture): writes copies under
    /// `<cache>/ieum-tmp/home/incoming/<batchId>/` and queues the batch. Returns the batch id.
    pub fn enqueue_incoming_batch(&self, files: Vec<MockIncomingFile>) -> String {
        let mut guard = self.state.lock().unwrap();
        guard.incoming_counter += 1;
        let id = format!("batch-{}", guard.incoming_counter);
        let dir = guard.cache_dir().join(INCOMING_RELATIVE_DIR).join(&id);
        std::fs::create_dir_all(&dir).expect("create incoming batch dir");
        let mut taken = Vec::new();
        let mut out = Vec::new();
        for file in files {
            let name = unique_incoming_name(&file.name, &mut taken);
            let path = dir.join(&name);
            std::fs::write(&path, &file.bytes).expect("write incoming file");
            guard.incoming_mimes.insert(path.clone(), file.mime.clone());
            out.push(NativeIncomingFile {
                name,
                mime: file.mime,
                path,
                size_bytes: file.bytes.len() as u64,
            });
        }
        guard.incoming_batches.push_back(NativeIncomingBatch {
            id: id.clone(),
            files: out,
        });
        id
    }

    /// Whether the screen is currently kept on.
    pub fn keep_screen_on(&self) -> bool {
        self.state.lock().unwrap().keep_screen_on
    }

    /// The last theme passed to `set_app_theme` (`"system"` before the first call).
    pub fn app_theme(&self) -> String {
        let theme = &self.state.lock().unwrap().app_theme;
        if theme.is_empty() {
            "system".to_string()
        } else {
            theme.clone()
        }
    }

    /// What the next `input_access` calls answer (unknown before the first call).
    pub fn set_input_access(&self, state: InputAccess) {
        self.state.lock().unwrap().input_access = state;
    }

    /// What the next `play_update_status` calls answer (unknown before the first call).
    pub fn set_play_update_status(&self, status: PlayUpdateStatus) {
        self.state.lock().unwrap().play_update = status;
    }

    /// How many times `start_play_update` ran.
    pub fn play_updates_started(&self) -> usize {
        self.state.lock().unwrap().play_updates_started
    }

    /// What `store_region` answers.
    pub fn set_store_region(&self, region: Option<&str>) {
        self.state.lock().unwrap().store_region = region.map(str::to_string);
    }

    /// Every URL `open_external_url` accepted, oldest first.
    pub fn opened_urls(&self) -> Vec<String> {
        self.state.lock().unwrap().opened_urls.clone()
    }

    /// The files of the last successful `share_files` call.
    pub fn last_shared_files(&self) -> Vec<SharedFile> {
        self.state.lock().unwrap().last_shared_files.clone()
    }

    /// What `device_docs_access` answers from now on.
    pub fn set_device_docs_access(&self, access: DeviceDocsAccess) {
        self.state.lock().unwrap().device_access = access;
    }

    /// Whether the person turns the access on in the system page `request_device_docs_access`
    /// opens (only on a supported device).
    pub fn set_device_docs_grant_on_request(&self, grant: bool) {
        self.state.lock().unwrap().device_grant_on_request = grant;
    }

    /// How many times `request_device_docs_access` opened the system page.
    pub fn device_docs_requests(&self) -> usize {
        self.state.lock().unwrap().device_requests
    }

    /// Puts a document on the simulated shared storage. It opens through `open_persistent_uri`
    /// only while the access is on.
    pub fn add_device_doc(&self, doc: NativeDeviceDoc, bytes: &[u8]) {
        let mut guard = self.state.lock().unwrap();
        guard.files.insert(
            doc.uri.clone(),
            MockPickedDoc {
                uri: doc.uri.clone(),
                name: doc.name.clone(),
                bytes: bytes.to_vec(),
                writable: true,
                ephemeral: false,
            },
        );
        guard.device_docs.retain(|d| d.uri != doc.uri);
        guard.device_docs.push(doc);
    }

    /// Marks a simulated tree file as cloud-only (not downloaded locally, e.g. iCloud Drive).
    pub fn mark_uri_cloud_only(&self, uri: &str) {
        self.state
            .lock()
            .unwrap()
            .cloud_only_uris
            .insert(uri.to_string());
    }

    /// Registers a native PDF text extraction stub keyed by exact PDF bytes (for host tests).
    pub fn set_pdf_text_stub(&self, pdf_bytes: &[u8], result: NativePdfTextResult) {
        self.state
            .lock()
            .unwrap()
            .pdf_text_stubs
            .insert(pdf_bytes.to_vec(), result);
    }

    /// Paths passed to `exclude_from_backup` in host tests.
    pub fn backup_excluded_paths(&self) -> Vec<PathBuf> {
        self.state.lock().unwrap().backup_excluded_paths.clone()
    }
}

impl NativeFileBridge for HostFileBridge {
    fn pick_open_file(&self, _exts: &[String]) -> Result<PickedFile, NativeFsError> {
        let mut guard = self.state.lock().unwrap();
        let doc = guard
            .next_pick_open
            .take()
            .ok_or_else(|| NativeFsError::new(NativeFsErrorKind::UserCancelled, "no file picked"))?;
        Ok(PickedFile {
            uri: doc.uri,
            name: doc.name,
            writable: doc.writable,
            ephemeral: doc.ephemeral,
        })
    }

    fn create_save_file(
        &self,
        suggested_name: &str,
        _mime: &str,
    ) -> Result<PickedFile, NativeFsError> {
        let mut guard = self.state.lock().unwrap();
        let uri = guard
            .next_save_as_uri
            .take()
            .unwrap_or_else(|| format!("host://saved/{suggested_name}"));
        guard.revoked_uris.remove(&uri);
        guard
            .files
            .entry(uri.clone())
            .or_insert_with(|| MockPickedDoc {
                uri: uri.clone(),
                name: suggested_name.to_string(),
                bytes: Vec::new(),
                writable: true,
                ephemeral: false,
            });
        Ok(PickedFile {
            uri,
            name: suggested_name.to_string(),
            writable: true,
            ephemeral: false,
        })
    }

    fn open_persistent_uri(&self, uri: &str) -> Result<PickedFile, NativeFsError> {
        let guard = self.state.lock().unwrap();
        guard.check_tree_for_fs(uri)?;
        if uri.starts_with(DEVICE_DOC_URI_PREFIX) && !guard.device_access.granted {
            return Err(NativeFsError::new(
                NativeFsErrorKind::PermissionDenied,
                "whole-device document access is off",
            ));
        }
        if guard.revoked_uris.get(uri).copied().unwrap_or(false) {
            return Err(NativeFsError::new(
                NativeFsErrorKind::PermissionDenied,
                "persistent URI permission expired",
            ));
        }
        let target_uri = guard
            .refreshed_uris
            .get(uri)
            .map(String::as_str)
            .unwrap_or(uri);
        let doc = guard.files.get(target_uri).ok_or_else(|| {
            NativeFsError::new(NativeFsErrorKind::PermissionDenied, "URI not found")
        })?;
        Ok(PickedFile {
            uri: doc.uri.clone(),
            name: doc.name.clone(),
            writable: doc.writable,
            ephemeral: false,
        })
    }

    fn read_uri_bytes(&self, uri: &str) -> Result<Vec<u8>, NativeFsError> {
        let guard = self.state.lock().unwrap();
        guard.check_tree_for_fs(uri)?;
        if guard.revoked_uris.get(uri).copied().unwrap_or(false) {
            return Err(NativeFsError::new(
                NativeFsErrorKind::PermissionDenied,
                "URI permission expired",
            ));
        }
        guard
            .files
            .get(uri)
            .map(|d| d.bytes.clone())
            .ok_or_else(|| NativeFsError::new(NativeFsErrorKind::PermissionDenied, "URI missing"))
    }

    fn write_uri_bytes_atomic(&self, uri: &str, bytes: &[u8]) -> Result<(), NativeFsError> {
        let mut guard = self.state.lock().unwrap();
        guard.check_tree_for_fs(uri)?;
        if guard.revoked_uris.get(uri).copied().unwrap_or(false) {
            return Err(NativeFsError::new(
                NativeFsErrorKind::PermissionDenied,
                "URI permission expired",
            ));
        }
        let entry = guard.files.get_mut(uri).ok_or_else(|| {
            NativeFsError::new(NativeFsErrorKind::PermissionDenied, "URI missing")
        })?;
        if !entry.writable || entry.ephemeral {
            return Err(NativeFsError::new(
                NativeFsErrorKind::ReadOnlyUri,
                "URI is not writable",
            ));
        }
        entry.bytes = bytes.to_vec();
        Ok(())
    }

    fn share_file_bytes(
        &self,
        suggested_name: &str,
        mime: &str,
        bytes: &[u8],
    ) -> Result<(), NativeFsError> {
        let mut guard = self.state.lock().unwrap();
        guard.last_shared = Some((suggested_name.to_string(), mime.to_string(), bytes.to_vec()));
        Ok(())
    }

    fn copy_uri_to_file(&self, uri: &str, dest: &Path) -> Result<u64, NativeFsError> {
        let dies = {
            let mut guard = self.state.lock().unwrap();
            guard.own_file(dest)?;
            guard.dies_now().is_some()
        };
        if dies {
            panic!("the app died");
        }
        while self.state.lock().unwrap().stalled.contains(uri) {
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let bytes = self.read_uri_bytes(uri)?;
        std::fs::write(dest, &bytes)
            .map_err(|e| NativeFsError::new(NativeFsErrorKind::IoError, e.to_string()))?;
        Ok(bytes.len() as u64)
    }

    fn stream_file_to_uri(&self, uri: &str, src: &Path) -> Result<u64, NativeFsError> {
        let data = std::fs::read(src)
            .map_err(|e| NativeFsError::new(NativeFsErrorKind::IoError, e.to_string()))?;
        let mut guard = self.state.lock().unwrap();
        guard.own_file(src)?;
        guard.stream_count += 1;
        let plan = guard.stream_plans.pop_front().unwrap_or_default();
        let dies = guard.dies_now();
        guard.check_tree_for_fs(uri)?;
        if guard.revoked_uris.get(uri).copied().unwrap_or(false) {
            return Err(NativeFsError::new(
                NativeFsErrorKind::PermissionDenied,
                "URI permission expired",
            ));
        }
        let entry = guard.files.get_mut(uri).ok_or_else(|| {
            NativeFsError::new(NativeFsErrorKind::PermissionDenied, "URI missing")
        })?;
        if !entry.writable || entry.ephemeral {
            return Err(NativeFsError::new(
                NativeFsErrorKind::ReadOnlyUri,
                "URI is not writable",
            ));
        }
        if let Some(bytes) = dies {
            entry.bytes = data[..bytes.min(data.len())].to_vec();
            drop(guard);
            panic!("the app died");
        }
        match plan {
            StreamPlan::Normal => {
                entry.bytes = data;
                Ok(entry.bytes.len() as u64)
            }
            StreamPlan::FailAfter(n) => {
                entry.bytes = data[..n.min(data.len())].to_vec();
                Err(NativeFsError::new(
                    NativeFsErrorKind::IoError,
                    "stream broke while writing",
                ))
            }
            StreamPlan::Corrupt => {
                let mut wrong = data;
                match wrong.last_mut() {
                    Some(last) => *last ^= 0xff,
                    None => wrong.push(0),
                }
                entry.bytes = wrong;
                Ok(entry.bytes.len() as u64)
            }
        }
    }

    fn take_pending_open_intent(&self) -> Option<PickedFile> {
        let mut guard = self.state.lock().unwrap();
        guard.pending_intents.pop_front().map(|doc| PickedFile {
            uri: doc.uri,
            name: doc.name,
            writable: doc.writable,
            ephemeral: doc.ephemeral,
        })
    }

    fn enqueue_incoming_url(&self, raw_url: &str, open_in_place: bool) -> bool {
        let Ok(parsed) = tauri::Url::parse(raw_url) else {
            return false;
        };
        if parsed.scheme() != "file" {
            return false;
        }
        let Ok(path) = parsed.to_file_path() else {
            return false;
        };
        let Ok(bytes) = std::fs::read(&path) else {
            return false;
        };
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("document")
            .to_string();
        let doc = MockPickedDoc {
            uri: raw_url.to_string(),
            name,
            bytes,
            writable: open_in_place,
            ephemeral: !open_in_place,
        };
        let mut guard = self.state.lock().unwrap();
        guard.files.insert(doc.uri.clone(), doc.clone());
        guard.revoked_uris.remove(&doc.uri);
        guard.pending_intents.push_back(doc);
        true
    }

    fn pick_folder(&self) -> Result<PickedFolder, NativeHomeError> {
        let mut guard = self.state.lock().unwrap();
        let uri = guard.next_pick_folder.take().ok_or_else(|| {
            NativeHomeError::new(NativeHomeErrorKind::UserCancelled, "no folder picked")
        })?;
        let default_name = uri.rsplit('/').next().unwrap_or(&uri).to_string();
        let tree = guard.trees.entry(uri.clone()).or_insert_with(|| HostTree {
            name: default_name,
            granted: false,
            missing: false,
            ops_supported: true,
        });
        tree.granted = true;
        tree.missing = false;
        Ok(PickedFolder {
            uri,
            name: tree.name.clone(),
        })
    }

    fn release_folder(&self, folder_uri: &str) -> Result<(), NativeHomeError> {
        let mut guard = self.state.lock().unwrap();
        if let Some(tree) = guard.trees.get_mut(folder_uri) {
            tree.granted = false;
        }
        Ok(())
    }

    fn check_folder_grant(&self, folder_uri: &str) -> FolderGrantState {
        let guard = self.state.lock().unwrap();
        match guard.trees.get(folder_uri) {
            None => FolderGrantState::Missing,
            Some(tree) if tree.missing => FolderGrantState::Missing,
            Some(tree) if !tree.granted => FolderGrantState::Revoked,
            Some(_) => FolderGrantState::Alive,
        }
    }

    fn check_folder_grant_with_refresh(
        &self,
        folder_uri: &str,
    ) -> (FolderGrantState, Option<String>) {
        let state = self.check_folder_grant(folder_uri);
        if state != FolderGrantState::Alive {
            return (state, None);
        }
        let refreshed = self
            .state
            .lock()
            .unwrap()
            .refreshed_folder_uris
            .get(folder_uri)
            .cloned();
        (state, refreshed)
    }

    fn list_folder(
        &self,
        folder_uri: &str,
        sub_path: &[String],
    ) -> Result<Vec<NativeFolderEntry>, NativeHomeError> {
        let guard = self.state.lock().unwrap();
        guard.tree_access(folder_uri)?;
        let mut dir = folder_uri.to_string();
        for part in sub_path {
            if !is_valid_document_name(part) {
                return Err(NativeHomeError::new(
                    NativeHomeErrorKind::NotFound,
                    "invalid sub folder name",
                ));
            }
            dir = format!("{dir}/{part}");
            if !guard.tree_dirs.contains(&dir) {
                return Err(NativeHomeError::new(
                    NativeHomeErrorKind::NotFound,
                    "sub folder missing",
                ));
            }
        }
        let prefix = format!("{dir}/");
        let direct_child = |key: &str| -> Option<String> {
            key.strip_prefix(prefix.as_str())
                .filter(|rest| !rest.is_empty() && !rest.contains('/'))
                .map(str::to_string)
        };
        let mut entries = Vec::new();
        for key in &guard.tree_dirs {
            if let Some(name) = direct_child(key) {
                entries.push(NativeFolderEntry {
                    uri: key.clone(),
                    name,
                    is_dir: true,
                    mime: None,
                    size_bytes: None,
                    modified_ms: None,
                });
            }
        }
        for (key, doc) in &guard.files {
            if direct_child(key).is_some() {
                let meta = guard.file_meta.get(key);
                entries.push(NativeFolderEntry {
                    uri: key.clone(),
                    name: doc.name.clone(),
                    is_dir: false,
                    mime: meta.and_then(|m| m.mime.clone()),
                    size_bytes: Some(doc.bytes.len() as u64),
                    modified_ms: meta.and_then(|m| m.modified_ms),
                });
            }
        }
        Ok(entries)
    }

    fn rename_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
        let mut guard = self.state.lock().unwrap();
        guard.check_home_doc(uri)?;
        let new_uri = guard.sibling_uri(uri, new_name)?;
        let mut doc = guard.files.remove(uri).expect("checked above");
        doc.uri = new_uri.clone();
        doc.name = new_name.to_string();
        guard.files.insert(new_uri.clone(), doc);
        if let Some(meta) = guard.file_meta.remove(uri) {
            guard.file_meta.insert(new_uri.clone(), meta);
        }
        guard.revoked_uris.remove(&new_uri);
        Ok(new_uri)
    }

    fn copy_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
        let mut guard = self.state.lock().unwrap();
        guard.check_home_doc(uri)?;
        let new_uri = guard.sibling_uri(uri, new_name)?;
        let bytes = guard.files.get(uri).expect("checked above").bytes.clone();
        let mime = guard.file_meta.get(uri).and_then(|m| m.mime.clone());
        let modified = guard
            .file_meta
            .values()
            .filter_map(|m| m.modified_ms)
            .max()
            .unwrap_or(0)
            + 1;
        guard.files.insert(
            new_uri.clone(),
            MockPickedDoc {
                uri: new_uri.clone(),
                name: new_name.to_string(),
                bytes,
                writable: true,
                ephemeral: false,
            },
        );
        guard.file_meta.insert(
            new_uri.clone(),
            HostFileMeta {
                mime,
                modified_ms: Some(modified),
            },
        );
        guard.revoked_uris.remove(&new_uri);
        Ok(new_uri)
    }

    fn delete_document(&self, uri: &str) -> Result<(), NativeHomeError> {
        let mut guard = self.state.lock().unwrap();
        if guard.tree_of(uri).is_some() {
            guard.check_home_doc(uri)?;
        } else {
            let file = guard.files.get(uri).ok_or_else(|| {
                NativeHomeError::new(NativeHomeErrorKind::NotFound, "unknown document")
            })?;
            if !file.writable || file.ephemeral || guard.revoked_uris.get(uri) == Some(&true) {
                return Err(NativeHomeError::new(
                    NativeHomeErrorKind::NotSupportedHere,
                    "no persistent write grant",
                ));
            }
        }
        guard.files.remove(uri);
        guard.file_meta.remove(uri);
        Ok(())
    }

    fn share_files(&self, uris: &[String]) -> Result<(), NativeHomeError> {
        let mut guard = self.state.lock().unwrap();
        if uris.is_empty() {
            return Err(NativeHomeError::new(
                NativeHomeErrorKind::InvalidArgument,
                "nothing to share",
            ));
        }
        let cache = std::fs::canonicalize(guard.cache_dir()).ok();
        let mut shared = Vec::with_capacity(uris.len());
        for uri in uris {
            if let Some(doc) = guard.files.get(uri) {
                guard.check_tree_for_fs(uri)?;
                if guard.revoked_uris.get(uri).copied().unwrap_or(false) {
                    return Err(NativeHomeError::new(
                        NativeHomeErrorKind::PermissionDenied,
                        "URI permission expired",
                    ));
                }
                let mime = guard
                    .file_meta
                    .get(uri)
                    .and_then(|m| m.mime.clone())
                    .unwrap_or_else(|| "application/octet-stream".to_string());
                shared.push(SharedFile {
                    name: doc.name.clone(),
                    mime,
                    bytes: doc.bytes.clone(),
                });
                continue;
            }
            let path = Path::new(uri);
            let in_cache = path.is_absolute()
                && cache.as_ref().is_some_and(|cache| {
                    std::fs::canonicalize(path).is_ok_and(|p| p.starts_with(cache) && p.is_file())
                });
            if !in_cache {
                return Err(NativeHomeError::new(
                    NativeHomeErrorKind::NotFound,
                    "nothing to share at this location",
                ));
            }
            let bytes = std::fs::read(path)
                .map_err(|e| NativeHomeError::new(NativeHomeErrorKind::IoError, e.to_string()))?;
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "file".to_string());
            let mime = guard
                .incoming_mimes
                .get(path)
                .cloned()
                .unwrap_or_else(|| "application/octet-stream".to_string());
            shared.push(SharedFile { name, mime, bytes });
        }
        guard.last_shared_files = shared;
        Ok(())
    }

    fn take_incoming_batch(&self) -> Option<NativeIncomingBatch> {
        self.state.lock().unwrap().incoming_batches.pop_front()
    }

    fn set_keep_screen_on(&self, on: bool) -> Result<(), NativeHomeError> {
        self.state.lock().unwrap().keep_screen_on = on;
        Ok(())
    }

    fn set_app_theme(&self, theme: &str) -> Result<(), NativeHomeError> {
        let normalized = match theme {
            "light" | "dark" | "system" => theme,
            _ => "system",
        };
        self.state.lock().unwrap().app_theme = normalized.to_string();
        Ok(())
    }

    fn input_access(&self) -> InputAccess {
        self.state.lock().unwrap().input_access
    }

    fn play_update_status(&self) -> PlayUpdateStatus {
        self.state.lock().unwrap().play_update
    }

    fn start_play_update(&self) -> Result<(), NativeHomeError> {
        self.state.lock().unwrap().play_updates_started += 1;
        Ok(())
    }

    fn store_region(&self) -> Option<String> {
        self.state.lock().unwrap().store_region.clone()
    }

    fn open_external_url(&self, url: &str) -> Result<(), NativeHomeError> {
        if !is_openable_external_url(url) {
            return Err(NativeHomeError::new(
                NativeHomeErrorKind::InvalidArgument,
                "only http, https, and mailto URLs are opened",
            ));
        }
        self.state.lock().unwrap().opened_urls.push(url.to_string());
        Ok(())
    }

    fn native_dirs(&self) -> Result<NativeDirs, NativeHomeError> {
        let cache_dir = self.state.lock().unwrap().cache_dir();
        Ok(NativeDirs {
            share_temp_dir: cache_dir.join("shared"),
            cache_dir,
        })
    }

    fn print_pdf_from_path(&self, path: &Path, job_name: &str) -> Result<(), NativeFsError> {
        let bytes = std::fs::read(path)
            .map_err(|e| NativeFsError::new(NativeFsErrorKind::IoError, e.to_string()))?;
        self.state
            .lock()
            .unwrap()
            .printed_pdfs
            .push((job_name.to_string(), bytes));
        let _ = std::fs::remove_file(path);
        Ok(())
    }

    fn share_file_from_path(
        &self,
        path: &Path,
        suggested_name: &str,
        mime: &str,
    ) -> Result<(), NativeFsError> {
        let bytes = std::fs::read(path)
            .map_err(|e| NativeFsError::new(NativeFsErrorKind::IoError, e.to_string()))?;
        let mut guard = self.state.lock().unwrap();
        guard.last_shared = Some((suggested_name.to_string(), mime.to_string(), bytes));
        Ok(())
    }

    fn render_pdf_thumbnail(
        &self,
        _src_path: &Path,
        dest_png_path: &Path,
        _max_px: u32,
    ) -> Result<bool, NativeFsError> {
        let stub = {
            let mut guard = self.state.lock().unwrap();
            guard.pdf_thumb_calls += 1;
            guard.pdf_thumb_stub.clone()
        };
        let Some(png) = stub else {
            return Ok(false);
        };
        if let Some(parent) = dest_png_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| NativeFsError::new(NativeFsErrorKind::IoError, e.to_string()))?;
        }
        std::fs::write(dest_png_path, png)
            .map_err(|e| NativeFsError::new(NativeFsErrorKind::IoError, e.to_string()))?;
        Ok(true)
    }

    fn device_docs_access(&self) -> DeviceDocsAccess {
        self.state.lock().unwrap().device_access
    }

    fn request_device_docs_access(&self) -> DeviceDocsAccess {
        let mut guard = self.state.lock().unwrap();
        if !guard.device_access.supported {
            return DeviceDocsAccess::UNSUPPORTED;
        }
        guard.device_requests += 1;
        if guard.device_grant_on_request {
            guard.device_access.granted = true;
        }
        guard.device_access
    }

    fn list_device_docs(&self, exts: &[String]) -> Result<Vec<NativeDeviceDoc>, NativeHomeError> {
        let guard = self.state.lock().unwrap();
        if !guard.device_access.supported {
            return Ok(Vec::new());
        }
        if !guard.device_access.granted {
            return Err(NativeHomeError::new(
                NativeHomeErrorKind::PermissionDenied,
                "whole-device document access is off",
            ));
        }
        let wanted: BTreeSet<String> = exts
            .iter()
            .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
            .filter(|e| !e.is_empty())
            .collect();
        Ok(guard
            .device_docs
            .iter()
            .filter(|doc| {
                doc.name
                    .rsplit_once('.')
                    .is_some_and(|(stem, ext)| !stem.is_empty() && wanted.contains(&ext.to_ascii_lowercase()))
            })
            .cloned()
            .collect())
    }

    fn walk_folder_tree(
        &self,
        folder_uri: &str,
        sub_path: &[String],
        exts: &[String],
    ) -> Result<Vec<NativeWalkedFile>, NativeHomeError> {
        const MAX_DEPTH: usize = 64;
        let guard = self.state.lock().unwrap();
        guard.tree_access(folder_uri)?;
        let mut dir = folder_uri.to_string();
        for part in sub_path {
            if !is_valid_document_name(part) {
                return Err(NativeHomeError::new(
                    NativeHomeErrorKind::NotFound,
                    "invalid sub folder name",
                ));
            }
            dir = format!("{dir}/{part}");
            if !guard.tree_dirs.contains(&dir) {
                return Err(NativeHomeError::new(
                    NativeHomeErrorKind::NotFound,
                    "sub folder missing",
                ));
            }
        }
        let wanted: BTreeSet<String> = exts
            .iter()
            .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
            .filter(|e| !e.is_empty())
            .collect();
        let prefix = format!("{dir}/");
        let mut out = Vec::new();
        for (key, doc) in &guard.files {
            let Some(rest) = key.strip_prefix(prefix.as_str()) else {
                continue;
            };
            let segments: Vec<&str> = rest.split('/').collect();
            if segments.is_empty() || segments.len() > MAX_DEPTH + 1 {
                continue;
            }
            if segments.iter().any(|seg| seg.starts_with('.')) {
                continue;
            }
            if !wanted.is_empty() {
                let matched = doc.name.rsplit_once('.').is_some_and(|(stem, ext)| {
                    !stem.is_empty() && wanted.contains(&ext.to_ascii_lowercase())
                });
                if !matched {
                    continue;
                }
            }
            let relative_path = if segments.len() > 1 {
                segments[..segments.len() - 1].join("/")
            } else {
                String::new()
            };
            let meta = guard.file_meta.get(key);
            out.push(NativeWalkedFile {
                uri: key.clone(),
                name: doc.name.clone(),
                relative_path,
                size_bytes: Some(doc.bytes.len() as u64),
                modified_ms: meta.and_then(|m| m.modified_ms),
                cloud_only: guard.cloud_only_uris.contains(key),
            });
        }
        Ok(out)
    }

    fn extract_pdf_pages(&self, src_path: &Path) -> Result<Option<NativePdfTextResult>, NativeFsError> {
        let bytes = std::fs::read(src_path)
            .map_err(|e| NativeFsError::new(NativeFsErrorKind::IoError, e.to_string()))?;
        let guard = self.state.lock().unwrap();
        Ok(guard.pdf_text_stubs.get(&bytes).cloned())
    }

    fn exclude_from_backup(&self, path: &Path) -> Result<(), NativeFsError> {
        self.state
            .lock()
            .unwrap()
            .backup_excluded_paths
            .push(path.to_path_buf());
        Ok(())
    }
}

/// Writes the local file `src` over the document at `uri` so that a failure never leaves it
/// half-written. Android providers truncate a document before writing, so the original is first
/// copied into `work_dir`; after writing, the document is read back and compared with `src`. If
/// the write fails or the document differs, the copy is written back. When even that fails, the
/// copy stays in `work_dir` and the error says so. A document that cannot be read first is not
/// touched. Bytes travel through local files, never as one size-limited string argument.
pub fn write_uri_from_file(
    bridge: &dyn NativeFileBridge,
    uri: &str,
    src: &Path,
    work_dir: &Path,
) -> Result<(), NativeFsError> {
    std::fs::create_dir_all(work_dir).map_err(io_error)?;
    let saf = uri.starts_with("content://");
    let recovery_dir = work_dir.join(SAF_RECOVERY_DIR);
    if saf {
        std::fs::create_dir_all(&recovery_dir).map_err(io_error)?;
    }
    let rollback = unique_work_path(if saf { &recovery_dir } else { work_dir }, "rollback");
    let pending = rollback.with_extension("pending");
    if let Err(err) = bridge.copy_uri_to_file(uri, &rollback) {
        let _ = std::fs::remove_file(&rollback);
        return Err(err);
    }
    if saf {
        if let Err(err) = mark_saf_write_started(&rollback, &pending, uri) {
            let _ = std::fs::remove_file(&pending);
            let _ = std::fs::remove_file(&rollback);
            return Err(err);
        }
    }
    let complete = || {
        if saf {
            let done = pending.with_extension("complete");
            std::fs::rename(&pending, &done).map_err(io_error)?;
            sync_directory(&recovery_dir)?;
            let _ = std::fs::remove_file(&rollback);
            let _ = std::fs::remove_file(done);
            // Leave no empty folder behind; this fails while another write keeps a record.
            let _ = std::fs::remove_dir(&recovery_dir);
        } else {
            let _ = std::fs::remove_file(&rollback);
        }
        Ok(())
    };
    match stream_and_verify(bridge, uri, src, work_dir) {
        Ok(()) => complete(),
        Err(err) => {
            let restored = stream_and_verify(bridge, uri, &rollback, work_dir).is_ok();
            let note = if restored {
                complete()?;
                "original restored".to_string()
            } else {
                format!(
                    "original NOT restored; its copy is kept at {}",
                    rollback.display()
                )
            };
            Err(NativeFsError::new(err.kind, format!("{}; {note}", err.detail)))
        }
    }
}

fn mark_saf_write_started(backup: &Path, marker: &Path, uri: &str) -> Result<(), NativeFsError> {
    use std::io::Write;
    std::fs::OpenOptions::new()
        .write(true)
        .open(backup)
        .and_then(|file| file.sync_all())
        .map_err(io_error)?;
    let mut record = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(marker)
        .map_err(io_error)?;
    record.write_all(uri.as_bytes()).map_err(io_error)?;
    record.sync_all().map_err(io_error)?;
    let dir = marker.parent().expect("a rollback marker has a parent");
    sync_directory(dir)?;
    sync_directory(dir.parent().expect("the recovery directory has a parent"))
}

fn sync_directory(path: &Path) -> Result<(), NativeFsError> {
    #[cfg(unix)]
    std::fs::File::open(path)
        .and_then(|dir| dir.sync_all())
        .map_err(io_error)?;
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}

/// SAF writes from an earlier process for which the original bytes are still available.
pub fn has_interrupted_saf_write(work_dir: &Path, started_at: std::time::SystemTime) -> bool {
    let Ok(entries) = std::fs::read_dir(work_dir.join(SAF_RECOVERY_DIR)) else {
        return false;
    };
    entries.filter_map(Result::ok).any(|entry| {
        let path = entry.path();
        path.extension().is_some_and(|ext| ext == "pending")
            && !path.with_extension("complete").is_file()
            && path.with_extension("").is_file()
            && entry
                .metadata()
                .and_then(|meta| meta.modified())
                .is_ok_and(|time| time < started_at)
    })
}

/// Writes the local file `src` into a newly created document at `uri` (from `create_save_file`)
/// and reads it back to verify the written bytes match `src`. Unlike `write_uri_from_file`, this
/// skips the pre-write rollback copy because there is no prior content and some cloud
/// `DocumentsProvider` implementations reject reads on an uninitialized 0-byte document before
/// the first write.
pub fn write_new_uri_from_file(
    bridge: &dyn NativeFileBridge,
    uri: &str,
    src: &Path,
    work_dir: &Path,
) -> Result<(), NativeFsError> {
    std::fs::create_dir_all(work_dir).map_err(io_error)?;
    stream_and_verify(bridge, uri, src, work_dir)
}

fn stream_and_verify(
    bridge: &dyn NativeFileBridge,
    uri: &str,
    src: &Path,
    work_dir: &Path,
) -> Result<(), NativeFsError> {
    bridge.stream_file_to_uri(uri, src)?;
    let check = unique_work_path(work_dir, "verify");
    let result = bridge.copy_uri_to_file(uri, &check).and_then(|_| {
        if files_equal(src, &check)? {
            Ok(())
        } else {
            Err(NativeFsError::new(
                NativeFsErrorKind::IoError,
                "the written document differs from the saved file",
            ))
        }
    });
    let _ = std::fs::remove_file(&check);
    result
}

fn files_equal(a: &Path, b: &Path) -> Result<bool, NativeFsError> {
    use std::io::Read;
    let (meta_a, meta_b) = (
        std::fs::metadata(a).map_err(io_error)?,
        std::fs::metadata(b).map_err(io_error)?,
    );
    if meta_a.len() != meta_b.len() {
        return Ok(false);
    }
    let mut fa = std::io::BufReader::new(std::fs::File::open(a).map_err(io_error)?);
    let mut fb = std::io::BufReader::new(std::fs::File::open(b).map_err(io_error)?);
    let (mut ba, mut bb) = (vec![0u8; 64 * 1024], vec![0u8; 64 * 1024]);
    loop {
        let na = read_full(&mut fa, &mut ba)?;
        let nb = read_full(&mut fb, &mut bb)?;
        if na != nb || ba[..na] != bb[..nb] {
            return Ok(false);
        }
        if na == 0 {
            return Ok(true);
        }
    }

    fn read_full(r: &mut impl Read, buf: &mut [u8]) -> Result<usize, NativeFsError> {
        let mut filled = 0;
        while filled < buf.len() {
            let n = r.read(&mut buf[filled..]).map_err(io_error)?;
            if n == 0 {
                break;
            }
            filled += n;
        }
        Ok(filled)
    }
}

fn io_error(e: std::io::Error) -> NativeFsError {
    NativeFsError::new(NativeFsErrorKind::IoError, e.to_string())
}

/// A file name in `work_dir` no other write of this process uses.
pub fn unique_work_path(work_dir: &Path, tag: &str) -> PathBuf {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    work_dir.join(format!(
        "{tag}-{}-{nanos}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::SeqCst)
    ))
}

#[cfg(test)]
mod search_bridge_tests {
    use super::*;

    #[test]
    fn host_bridge_walk_tree_filters_extensions_skips_hidden_and_marks_cloud_only() {
        let bridge = HostFileBridge::new();
        let tree_uri = "content://tree/docs";
        bridge.add_tree(tree_uri, "docs");
        bridge.add_tree_file(tree_uri, "root.hwp", b"hwp", "application/x-hwp", 100);
        bridge.add_tree_file(tree_uri, "sub/nested.pdf", b"%PDF-1.7", "application/pdf", 200);
        bridge.add_tree_file(tree_uri, ".hidden/secret.hwp", b"skip", "application/x-hwp", 300);
        bridge.add_tree_file(tree_uri, "sub/.dotfile.txt", b"skip", "text/plain", 400);
        bridge.add_tree_file(tree_uri, "sub/ignored.doc", b"old", "application/msword", 500);
        bridge.grant_tree_for_test(tree_uri);

        let all = bridge
            .walk_folder_tree(tree_uri, &[], &["hwp".into(), "pdf".into(), "txt".into()])
            .unwrap();
        assert_eq!(all.len(), 2);
        let pdf = all.iter().find(|f| f.name == "nested.pdf").unwrap();
        assert_eq!(pdf.relative_path, "sub");
        assert!(!pdf.cloud_only);

        bridge.mark_uri_cloud_only(&pdf.uri);
        let sub_only = bridge
            .walk_folder_tree(tree_uri, &["sub".into()], &["pdf".into()])
            .unwrap();
        assert_eq!(sub_only.len(), 1);
        assert!(sub_only[0].cloud_only);

        let pdf_bytes = b"%PDF-1.7";
        bridge.set_pdf_text_stub(
            pdf_bytes,
            NativePdfTextResult {
                status: "ok".to_string(),
                page_count: 1,
                pages: vec![NativePdfPageText {
                    page: 1,
                    text: "hello pdf".to_string(),
                }],
            },
        );
        let tmp_pdf = std::env::temp_dir().join("ieum-plugin-search-test.pdf");
        std::fs::write(&tmp_pdf, pdf_bytes).unwrap();
        let extracted = bridge.extract_pdf_pages(&tmp_pdf).unwrap().unwrap();
        let _ = std::fs::remove_file(&tmp_pdf);
        assert_eq!(extracted.status, "ok");
        assert_eq!(extracted.pages.len(), 1);

        let excluded_dir = PathBuf::from("search-index");
        bridge.exclude_from_backup(&excluded_dir).unwrap();
        assert!(bridge.backup_excluded_paths().contains(&excluded_dir));
    }
}
