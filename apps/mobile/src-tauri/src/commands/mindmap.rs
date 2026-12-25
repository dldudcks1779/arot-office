//! Slot for mobile v2 track V1 (mindmap) Tauri commands.
//!
//! `mobile_mindmap_save_export` and `mobile_mindmap_share_export` write or share an exported
//! mind map artifact (PNG, SVG, or Markdown outline) without touching the active session,
//! recent list, or recovery copies held by `MobileFileService`.

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use serde::Serialize;
use std::sync::Arc;
use tauri::State;
use tauri_plugin_ieum_mobile::fs::{NativeFileBridge, NativeFsError, NativeFsErrorKind};

/// PNG image export MIME type.
pub const MINDMAP_EXPORT_MIME_PNG: &str = "image/png";
/// SVG image export MIME type.
pub const MINDMAP_EXPORT_MIME_SVG: &str = "image/svg+xml";
/// Markdown outline export MIME type.
pub const MINDMAP_EXPORT_MIME_MD: &str = "text/markdown";

/// The only MIME types accepted by mind map export commands.
pub const MINDMAP_EXPORT_MIMES: [&str; 3] = [
    MINDMAP_EXPORT_MIME_PNG,
    MINDMAP_EXPORT_MIME_SVG,
    MINDMAP_EXPORT_MIME_MD,
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MindmapSaveExportResult {
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MindmapShareExportResult {
    pub ok: bool,
}

/// V1 managed state: holds the OS file bridge without touching document session state.
pub struct MobileMindmapState {
    bridge: Arc<dyn NativeFileBridge>,
}

impl MobileMindmapState {
    pub fn new(bridge: Arc<dyn NativeFileBridge>) -> Self {
        Self { bridge }
    }

    fn decode_validated(&self, mime: &str, bytes_base64: &str) -> MobileResult<Vec<u8>> {
        if !MINDMAP_EXPORT_MIMES.contains(&mime) {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.mindmap.exportMime",
                mime.to_string(),
            ));
        }
        B64.decode(bytes_base64).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.decode.base64",
                e.to_string(),
            )
        })
    }

    /// Validates MIME and payload, opens the system save dialog, and writes bytes atomically.
    pub fn save_export(
        &self,
        suggested_name: &str,
        mime: &str,
        bytes_base64: &str,
    ) -> MobileResult<MindmapSaveExportResult> {
        let bytes = self.decode_validated(mime, bytes_base64)?;
        let picked = self
            .bridge
            .create_save_file(suggested_name, mime)
            .map_err(map_fs_error)?;
        self.bridge
            .write_uri_bytes_atomic(&picked.uri, &bytes)
            .map_err(map_fs_error)?;
        Ok(MindmapSaveExportResult { name: picked.name })
    }

    /// Validates MIME and payload and hands the exported file to the OS share sheet.
    pub fn share_export(
        &self,
        suggested_name: &str,
        mime: &str,
        bytes_base64: &str,
    ) -> MobileResult<MindmapShareExportResult> {
        let bytes = self.decode_validated(mime, bytes_base64)?;
        self.bridge
            .share_file_bytes(suggested_name, mime, &bytes)
            .map_err(map_fs_error)?;
        Ok(MindmapShareExportResult { ok: true })
    }
}

fn map_fs_error(err: NativeFsError) -> MobileError {
    match err.kind {
        NativeFsErrorKind::UserCancelled => MobileError::with_detail(
            MobileErrorCode::UserCancelled,
            "mobile.fs.cancelled",
            err.detail,
        ),
        NativeFsErrorKind::PermissionDenied => MobileError::with_detail(
            MobileErrorCode::PermissionDenied,
            "mobile.fs.permissionDenied",
            err.detail,
        ),
        NativeFsErrorKind::ReadOnlyUri => MobileError::with_detail(
            MobileErrorCode::ReadOnlyUri,
            "mobile.fs.readOnly",
            err.detail,
        ),
        NativeFsErrorKind::IoError => MobileError::with_detail(
            MobileErrorCode::InternalError,
            "mobile.fs.ioError",
            err.detail,
        ),
    }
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
pub async fn mobile_mindmap_save_export(
    state: State<'_, Arc<MobileMindmapState>>,
    suggested_name: String,
    mime: String,
    bytes_base64: String,
) -> MobileResult<MindmapSaveExportResult> {
    let mm = state.inner().clone();
    run_blocking(move || mm.save_export(&suggested_name, &mime, &bytes_base64)).await
}

#[tauri::command]
pub async fn mobile_mindmap_share_export(
    state: State<'_, Arc<MobileMindmapState>>,
    suggested_name: String,
    mime: String,
    bytes_base64: String,
) -> MobileResult<MindmapShareExportResult> {
    let mm = state.inner().clone();
    run_blocking(move || mm.share_export(&suggested_name, &mime, &bytes_base64)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::{MobileDocFormat, MobileFileService};
    use std::path::Path;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri_plugin_ieum_mobile::fs::{
        FolderGrantState, HostFileBridge, MockPickedDoc, NativeDirs, NativeFolderEntry,
        NativeHomeError, NativeIncomingBatch, PickedFile, PickedFolder,
    };

    struct FakeBridge {
        inner: HostFileBridge,
        cancel_save: AtomicBool,
        save_calls: Mutex<Vec<(String, String)>>,
        share_calls: Mutex<Vec<(String, String, Vec<u8>)>>,
    }

    impl FakeBridge {
        fn new() -> Self {
            Self {
                inner: HostFileBridge::new(),
                cancel_save: AtomicBool::new(false),
                save_calls: Mutex::new(Vec::new()),
                share_calls: Mutex::new(Vec::new()),
            }
        }
    }

    impl NativeFileBridge for FakeBridge {
        fn pick_open_file(&self, exts: &[String]) -> Result<PickedFile, NativeFsError> {
            self.inner.pick_open_file(exts)
        }

        fn create_save_file(
            &self,
            suggested_name: &str,
            mime: &str,
        ) -> Result<PickedFile, NativeFsError> {
            self.save_calls
                .lock()
                .unwrap()
                .push((suggested_name.to_string(), mime.to_string()));
            if self.cancel_save.load(Ordering::SeqCst) {
                return Err(NativeFsError::new(
                    NativeFsErrorKind::UserCancelled,
                    "cancelled",
                ));
            }
            self.inner.create_save_file(suggested_name, mime)
        }

        fn open_persistent_uri(&self, uri: &str) -> Result<PickedFile, NativeFsError> {
            self.inner.open_persistent_uri(uri)
        }

        fn read_uri_bytes(&self, uri: &str) -> Result<Vec<u8>, NativeFsError> {
            self.inner.read_uri_bytes(uri)
        }

        fn write_uri_bytes_atomic(&self, uri: &str, bytes: &[u8]) -> Result<(), NativeFsError> {
            self.inner.write_uri_bytes_atomic(uri, bytes)
        }

        fn share_file_bytes(
            &self,
            suggested_name: &str,
            mime: &str,
            bytes: &[u8],
        ) -> Result<(), NativeFsError> {
            self.share_calls.lock().unwrap().push((
                suggested_name.to_string(),
                mime.to_string(),
                bytes.to_vec(),
            ));
            self.inner.share_file_bytes(suggested_name, mime, bytes)
        }

        fn take_pending_open_intent(&self) -> Option<PickedFile> {
            self.inner.take_pending_open_intent()
        }

        fn copy_uri_to_file(&self, uri: &str, dest: &Path) -> Result<u64, NativeFsError> {
            self.inner.copy_uri_to_file(uri, dest)
        }

        fn stream_file_to_uri(&self, uri: &str, src: &Path) -> Result<u64, NativeFsError> {
            self.inner.stream_file_to_uri(uri, src)
        }

        fn pick_folder(&self) -> Result<PickedFolder, NativeHomeError> {
            self.inner.pick_folder()
        }

        fn release_folder(&self, folder_uri: &str) -> Result<(), NativeHomeError> {
            self.inner.release_folder(folder_uri)
        }

        fn check_folder_grant(&self, folder_uri: &str) -> FolderGrantState {
            self.inner.check_folder_grant(folder_uri)
        }

        fn list_folder(
            &self,
            folder_uri: &str,
            sub_path: &[String],
        ) -> Result<Vec<NativeFolderEntry>, NativeHomeError> {
            self.inner.list_folder(folder_uri, sub_path)
        }

        fn rename_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
            self.inner.rename_document(uri, new_name)
        }

        fn copy_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
            self.inner.copy_document(uri, new_name)
        }

        fn delete_document(&self, uri: &str) -> Result<(), NativeHomeError> {
            self.inner.delete_document(uri)
        }

        fn share_files(&self, uris: &[String]) -> Result<(), NativeHomeError> {
            self.inner.share_files(uris)
        }

        fn take_incoming_batch(&self) -> Option<NativeIncomingBatch> {
            self.inner.take_incoming_batch()
        }

        fn set_keep_screen_on(&self, on: bool) -> Result<(), NativeHomeError> {
            self.inner.set_keep_screen_on(on)
        }

        fn open_external_url(&self, url: &str) -> Result<(), NativeHomeError> {
            self.inner.open_external_url(url)
        }

        fn native_dirs(&self) -> Result<NativeDirs, NativeHomeError> {
            self.inner.native_dirs()
        }
    }

    fn setup() -> (
        tempfile::TempDir,
        Arc<FakeBridge>,
        MobileFileService,
        MobileMindmapState,
    ) {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = Arc::new(FakeBridge::new());
        let svc = MobileFileService::new(tmp.path().to_path_buf(), bridge.clone()).unwrap();
        let mm = MobileMindmapState::new(bridge.clone());
        (tmp, bridge, svc, mm)
    }

    #[test]
    fn saves_and_shares_each_allowed_export_mime_type() {
        let (_tmp, bridge, _svc, mm) = setup();
        for (name, mime, payload) in [
            ("map.png", MINDMAP_EXPORT_MIME_PNG, b"PNG".as_slice()),
            ("map.svg", MINDMAP_EXPORT_MIME_SVG, b"<svg/>".as_slice()),
            ("map.md", MINDMAP_EXPORT_MIME_MD, b"# Root\n".as_slice()),
        ] {
            let uri = format!("content://exports/{name}");
            bridge.inner.set_next_save_as_uri(uri.clone());
            let saved = mm.save_export(name, mime, &B64.encode(payload)).unwrap();
            assert_eq!(saved.name, name);
            assert_eq!(bridge.inner.read_stored_uri(&uri), Some(payload.to_vec()));

            let shared = mm.share_export(name, mime, &B64.encode(payload)).unwrap();
            assert!(shared.ok);
        }
        assert_eq!(bridge.share_calls.lock().unwrap().len(), 3);
    }

    #[test]
    fn rejects_disallowed_mimes_and_bad_base64_without_opening_dialog() {
        let (_tmp, bridge, _svc, mm) = setup();
        for bad_mime in ["text/html", "application/pdf", "application/x-executable", ""] {
            let err = mm
                .save_export("out.bin", bad_mime, &B64.encode(b"x"))
                .unwrap_err();
            assert_eq!(err.code, MobileErrorCode::InvalidArgument);
            let share_err = mm
                .share_export("out.bin", bad_mime, &B64.encode(b"x"))
                .unwrap_err();
            assert_eq!(share_err.code, MobileErrorCode::InvalidArgument);
        }
        let b64_err = mm
            .save_export("out.png", MINDMAP_EXPORT_MIME_PNG, "!!!bad!!!")
            .unwrap_err();
        assert_eq!(b64_err.code, MobileErrorCode::InvalidArgument);
        assert!(bridge.save_calls.lock().unwrap().is_empty());
        assert!(bridge.share_calls.lock().unwrap().is_empty());
    }

    #[test]
    fn export_keeps_active_xmind_session_recent_and_recovery_untouched() {
        let (_tmp, bridge, svc, mm) = setup();
        bridge.inner.set_next_pick_open(MockPickedDoc {
            uri: "content://docs/plan.xmind".into(),
            name: "plan.xmind".into(),
            bytes: b"XMIND-ORIG".to_vec(),
            writable: true,
            ephemeral: false,
        });
        let session = svc.pick_open_file(&["xmind".into()]).unwrap();
        svc.recovery_write(
            &session.doc_key,
            MobileDocFormat::Xmind,
            "plan.xmind",
            &B64.encode(b"XMIND-DRAFT"),
        )
        .unwrap();
        let recents_before = svc.list_recent_docs().unwrap();

        bridge
            .inner
            .set_next_save_as_uri("content://exports/plan.md");
        mm.save_export("plan.md", MINDMAP_EXPORT_MIME_MD, &B64.encode(b"# Plan\n"))
            .unwrap();

        assert_eq!(svc.list_recent_docs().unwrap(), recents_before);
        assert_eq!(
            svc.recovery_read(&session.doc_key).unwrap(),
            B64.encode(b"XMIND-DRAFT")
        );
        let read = svc.read_file_bytes(&session.session_id).unwrap();
        assert_eq!(B64.decode(read.bytes_base64).unwrap(), b"XMIND-ORIG");
    }

    #[test]
    fn cancelling_save_returns_user_cancelled() {
        let (_tmp, bridge, _svc, mm) = setup();
        bridge.cancel_save.store(true, Ordering::SeqCst);
        let err = mm
            .save_export("map.png", MINDMAP_EXPORT_MIME_PNG, &B64.encode(b"PNG"))
            .unwrap_err();
        assert_eq!(err.code, MobileErrorCode::UserCancelled);
    }
}
