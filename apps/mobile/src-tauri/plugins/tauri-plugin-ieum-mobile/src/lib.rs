pub mod app_update;
pub mod auth;
pub mod fs;
pub mod held;
pub mod input_access;
pub mod recorder;
pub mod scan;
pub mod sounds;
pub mod transcribe;

use crate::auth::{HostAuthBridge, NativeAuthBridge};
use crate::fs::{HostFileBridge, NativeFileBridge};
use crate::recorder::{HostRecorderBridge, NativeRecorderBridge};
use crate::scan::{HostScanBridge, NativeScanBridge};
use crate::sounds::{HostSoundsBridge, NativeSoundsBridge};
use crate::transcribe::{HostHearingBridge, NativeHearingBridge};
use std::sync::Arc;
use tauri::{
    AppHandle, Manager, Runtime,
    plugin::{Builder, TauriPlugin},
};

#[cfg(mobile)]
mod mobile_bridge {
    use crate::auth::NativeAuthBridge;
    #[cfg(target_os = "android")]
    use crate::fs::{DeviceDocsAccess, NativeDeviceDoc};
    #[cfg(target_os = "ios")]
    use crate::fs::NativePdfTextResult;
    use crate::fs::{
        FolderGrantState, NativeDirs, NativeFileBridge, NativeFolderEntry, NativeFsError,
        NativeFsErrorKind, NativeHomeError, NativeHomeErrorKind, NativeIncomingBatch,
        NativeWalkedFile, PickedFile, PickedFolder, WRITE_WORK_RELATIVE_DIR,
        is_openable_external_url, unique_work_path, write_uri_from_file,
    };
    #[cfg(target_os = "android")]
    use crate::app_update::PlayUpdateStatus;
    use crate::input_access::InputAccess;
    use crate::recorder::{
        BeginRecording, NativeRecorderBridge, RecorderRefusal, RecorderRequest, RecorderState,
    };
    use crate::scan::{
        BookCameraLaunchOutcome, BookCameraLaunchRequest, BookCameraSettings, NativeOcrLine,
        NativeScanBridge, NativeScanError, NativeScanErrorKind, ScanCapability, ScannedPageFile,
    };
    use crate::transcribe::{
        FetchModels, HearNote, HearRefusal, HearingState, NativeHearingBridge,
    };
    use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
    use serde::{Deserialize, Serialize};
    use std::path::{Path, PathBuf};
    use tauri::{Runtime, plugin::PluginHandle};

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct PickArgs<'a> {
        exts: &'a [String],
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct CreateSaveArgs<'a> {
        suggested_name: &'a str,
        mime: &'a str,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct UriArgs<'a> {
        uri: &'a str,
    }

    /// A document and a local file inside the app cache. Bytes travel through the file, never as
    /// one string argument (Android refuses strings over 20,000,000 characters).
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct UriPathArgs<'a> {
        uri: &'a str,
        path: &'a str,
        #[serde(skip_serializing_if = "Option::is_none")]
        max_bytes: Option<u64>,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct SharePathArgs<'a> {
        path: &'a str,
        suggested_name: &'a str,
        mime: &'a str,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct PrintPathArgs<'a> {
        path: &'a str,
        job_name: &'a str,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct RenderPdfThumbArgs<'a> {
        src_path: &'a str,
        dest_path: &'a str,
        max_px: u32,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct RenderPdfThumbResp {
        #[serde(default)]
        rendered: bool,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct SizeResp {
        size: u64,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct MasterKeyResp {
        key_base64: String,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct LaunchAuthArgs<'a> {
        auth_url: &'a str,
        callback_scheme: &'a str,
    }

    fn map_invoke_err(err: impl std::fmt::Display) -> NativeFsError {
        let msg = err.to_string();
        if msg.contains("USER_CANCELLED") || msg.contains("cancelled") {
            NativeFsError::new(NativeFsErrorKind::UserCancelled, msg)
        } else if msg.contains("PERMISSION_DENIED") || msg.contains("SecurityException") {
            NativeFsError::new(NativeFsErrorKind::PermissionDenied, msg)
        } else if msg.contains("READ_ONLY_URI") {
            NativeFsError::new(NativeFsErrorKind::ReadOnlyUri, msg)
        } else {
            NativeFsError::new(NativeFsErrorKind::IoError, msg)
        }
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct FolderListArgs<'a> {
        uri: &'a str,
        sub_path: &'a [String],
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct WalkFolderTreeArgs<'a> {
        uri: &'a str,
        sub_path: &'a [String],
        exts: &'a [String],
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct WalkFolderTreeResp {
        #[serde(default)]
        files: Vec<NativeWalkedFile>,
    }

    #[cfg(target_os = "ios")]
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct PathOnlyArgs<'a> {
        path: &'a str,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct NameArgs<'a> {
        uri: &'a str,
        new_name: &'a str,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct UrisArgs<'a> {
        uris: &'a [String],
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct KeepScreenOnArgs {
        on: bool,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct AppThemeArgs<'a> {
        theme: &'a str,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct UrlArgs<'a> {
        url: &'a str,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct EnqueueUrlArgs<'a> {
        url: &'a str,
        open_in_place: bool,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct EnqueueUrlResp {
        #[serde(default)]
        queued: bool,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct GrantResp {
        state: FolderGrantState,
        #[serde(default)]
        refreshed_uri: Option<String>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct EntriesResp {
        #[serde(default)]
        entries: Vec<NativeFolderEntry>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct UriResp {
        uri: String,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct BatchResp {
        #[serde(default)]
        batch: Option<NativeIncomingBatch>,
    }

    /// Maps the `CODE: message` rejections of the native home commands to error kinds.
    fn map_home_invoke_err(err: impl std::fmt::Display) -> NativeHomeError {
        let msg = err.to_string();
        let kind = if msg.contains("USER_CANCELLED") {
            NativeHomeErrorKind::UserCancelled
        } else if msg.contains("NOT_SUPPORTED") {
            NativeHomeErrorKind::NotSupportedHere
        } else if msg.contains("NAME_TAKEN") {
            NativeHomeErrorKind::NameTaken
        } else if msg.contains("NOT_FOUND") {
            NativeHomeErrorKind::NotFound
        } else if msg.contains("INVALID_ARGUMENT") {
            NativeHomeErrorKind::InvalidArgument
        } else if msg.contains("PERMISSION_DENIED") || msg.contains("SecurityException") {
            NativeHomeErrorKind::PermissionDenied
        } else {
            NativeHomeErrorKind::IoError
        };
        NativeHomeError::new(kind, msg)
    }

    pub struct MobilePluginFileBridge<R: Runtime> {
        handle: PluginHandle<R>,
    }

    impl<R: Runtime> MobilePluginFileBridge<R> {
        pub fn new(handle: PluginHandle<R>) -> Self {
            Self { handle }
        }

        /// `<cache>/ieum-tmp/home/write`: temporary copies of a document being read or written.
        fn write_work_dir(&self) -> Result<PathBuf, NativeFsError> {
            let dirs = self.native_dirs().map_err(home_to_fs_error)?;
            let dir = dirs.cache_dir.join(WRITE_WORK_RELATIVE_DIR);
            std::fs::create_dir_all(&dir).map_err(io_error)?;
            Ok(dir)
        }
    }

    fn io_error(e: std::io::Error) -> NativeFsError {
        NativeFsError::new(NativeFsErrorKind::IoError, e.to_string())
    }

    fn home_to_fs_error(e: NativeHomeError) -> NativeFsError {
        NativeFsError::new(NativeFsErrorKind::IoError, e.detail)
    }

    #[cfg(all(target_os = "ios", ieum_voice))]
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct SoundCopyArgs<'a> {
        uri: &'a str,
        path: &'a str,
        max_bytes: u64,
        keep_free: u64,
    }

    /// Copies a picked sound with the file plugin (`copyUriToFile` in `IeumFilePlugin.swift`), which
    /// looks at what is left free for every piece. It is also told how much there is now: it stops at the
    /// bytes it is told, so one more than that says that the file is longer.
    #[cfg(all(target_os = "ios", ieum_voice))]
    pub fn sound_copies<R: Runtime>(handle: PluginHandle<R>) -> crate::sounds::Copies {
        use crate::sounds::{SoundRefusal, free_space};
        std::sync::Arc::new(move |uri, to, spare| {
            let path = path_arg(to).map_err(|_| SoundRefusal::Failed)?;
            let free = to.parent().and_then(free_space).unwrap_or(0);
            let most = free.saturating_sub(spare);
            if most == 0 {
                return Err(SoundRefusal::Disk);
            }
            let args = SoundCopyArgs {
                uri,
                path,
                max_bytes: most.saturating_add(1),
                keep_free: spare,
            };
            let copied = handle.run_mobile_plugin::<SizeResp>("copyUriToFile", args);
            let size = copied.map_err(|e| {
                let why = e.to_string();
                if why.contains("NO_ROOM") {
                    SoundRefusal::Disk
                } else if why.contains("STOPPED") {
                    SoundRefusal::Stopped
                } else {
                    SoundRefusal::Gone
                }
            })?;
            if size.size > most { Err(SoundRefusal::Disk) } else { Ok(size.size) }
        })
    }

    /// Ends such a copy at its next piece.
    #[cfg(all(target_os = "ios", ieum_voice))]
    pub fn sound_copies_end<R: Runtime>(
        handle: PluginHandle<R>,
    ) -> std::sync::Arc<dyn Fn(&Path) + Send + Sync> {
        std::sync::Arc::new(move |to| {
            let args = serde_json::json!({ "path": to });
            let _ = handle.run_mobile_plugin::<serde_json::Value>("stopCopy", args);
        })
    }

    fn path_arg(path: &Path) -> Result<&str, NativeFsError> {
        path.to_str().ok_or_else(|| {
            NativeFsError::new(NativeFsErrorKind::IoError, "non-UTF-8 cache path")
        })
    }

    impl<R: Runtime> NativeFileBridge for MobilePluginFileBridge<R> {
        fn pick_open_file(&self, exts: &[String]) -> Result<PickedFile, NativeFsError> {
            self.handle
                .run_mobile_plugin("pickOpenFile", PickArgs { exts })
                .map_err(map_invoke_err)
        }

        fn create_save_file(
            &self,
            suggested_name: &str,
            mime: &str,
        ) -> Result<PickedFile, NativeFsError> {
            self.handle
                .run_mobile_plugin("createSaveFile", CreateSaveArgs { suggested_name, mime })
                .map_err(map_invoke_err)
        }

        fn open_persistent_uri(&self, uri: &str) -> Result<PickedFile, NativeFsError> {
            self.handle
                .run_mobile_plugin("openPersistentUri", UriArgs { uri })
                .map_err(map_invoke_err)
        }

        fn read_uri_bytes(&self, uri: &str) -> Result<Vec<u8>, NativeFsError> {
            let work = self.write_work_dir()?;
            let tmp = unique_work_path(&work, "read");
            let result = self
                .copy_uri_to_file(uri, &tmp)
                .and_then(|_| std::fs::read(&tmp).map_err(io_error));
            let _ = std::fs::remove_file(&tmp);
            result
        }

        fn read_uri_bytes_bounded(&self, uri: &str, max_bytes: usize) -> Result<Option<Vec<u8>>, NativeFsError> {
            let work = self.write_work_dir()?;
            let tmp = unique_work_path(&work, "read");
            let path = path_arg(&tmp)?;
            let result = self.handle.run_mobile_plugin::<SizeResp>(
                "copyUriToFile",
                UriPathArgs { uri, path, max_bytes: Some(max_bytes as u64 + 1) },
            ).map_err(map_invoke_err).and_then(|resp| {
                if resp.size > max_bytes as u64 {
                    Ok(None)
                } else {
                    std::fs::read(&tmp).map(Some).map_err(io_error)
                }
            });
            let _ = std::fs::remove_file(&tmp);
            result
        }

        fn write_uri_bytes_atomic(&self, uri: &str, bytes: &[u8]) -> Result<(), NativeFsError> {
            let work = self.write_work_dir()?;
            let src = unique_work_path(&work, "write");
            std::fs::write(&src, bytes).map_err(io_error)?;
            let result = write_uri_from_file(self, uri, &src, &work);
            let _ = std::fs::remove_file(&src);
            result
        }

        fn copy_uri_to_file(&self, uri: &str, dest: &Path) -> Result<u64, NativeFsError> {
            let path = path_arg(dest)?;
            let resp: SizeResp = self
                .handle
                .run_mobile_plugin("copyUriToFile", UriPathArgs { uri, path, max_bytes: None })
                .map_err(map_invoke_err)?;
            Ok(resp.size)
        }

        fn stream_file_to_uri(&self, uri: &str, src: &Path) -> Result<u64, NativeFsError> {
            let path = path_arg(src)?;
            let resp: SizeResp = self
                .handle
                .run_mobile_plugin("writeUriFromFile", UriPathArgs { uri, path, max_bytes: None })
                .map_err(map_invoke_err)?;
            Ok(resp.size)
        }

        fn share_file_bytes(
            &self,
            suggested_name: &str,
            mime: &str,
            bytes: &[u8],
        ) -> Result<(), NativeFsError> {
            let dirs = self.native_dirs().map_err(home_to_fs_error)?;
            let dir = unique_work_path(&dirs.share_temp_dir, "share");
            std::fs::create_dir_all(&dir).map_err(io_error)?;
            let safe_name: String = suggested_name
                .chars()
                .map(|c| if c == '/' || c == '\\' { '_' } else { c })
                .collect();
            let file = dir.join(safe_name);
            std::fs::write(&file, bytes).map_err(io_error)?;
            let path = path_arg(&file)?;
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin(
                    "shareFileFromPath",
                    SharePathArgs {
                        path,
                        suggested_name,
                        mime,
                    },
                )
                .map_err(map_invoke_err)?;
            Ok(())
        }

        fn take_pending_open_intent(&self) -> Option<PickedFile> {
            self.handle
                .run_mobile_plugin::<Option<PickedFile>>("takePendingOpenIntent", ())
                .ok()
                .flatten()
        }

        fn enqueue_incoming_url(&self, url: &str, open_in_place: bool) -> bool {
            self.handle
                .run_mobile_plugin::<EnqueueUrlResp>(
                    "enqueueIncomingUrlCommand",
                    EnqueueUrlArgs { url, open_in_place },
                )
                .map(|r| r.queued)
                .unwrap_or(false)
        }

        fn pick_folder(&self) -> Result<PickedFolder, NativeHomeError> {
            self.handle
                .run_mobile_plugin("pickFolder", ())
                .map_err(map_home_invoke_err)
        }

        fn release_folder(&self, folder_uri: &str) -> Result<(), NativeHomeError> {
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin("releaseFolder", UriArgs { uri: folder_uri })
                .map_err(map_home_invoke_err)?;
            Ok(())
        }

        fn check_folder_grant(&self, folder_uri: &str) -> FolderGrantState {
            self.check_folder_grant_with_refresh(folder_uri).0
        }

        fn check_folder_grant_with_refresh(
            &self,
            folder_uri: &str,
        ) -> (FolderGrantState, Option<String>) {
            self.handle
                .run_mobile_plugin::<GrantResp>("checkFolderGrant", UriArgs { uri: folder_uri })
                .map(|r| (r.state, r.refreshed_uri))
                .unwrap_or((FolderGrantState::Revoked, None))
        }

        fn list_folder(
            &self,
            folder_uri: &str,
            sub_path: &[String],
        ) -> Result<Vec<NativeFolderEntry>, NativeHomeError> {
            let resp: EntriesResp = self
                .handle
                .run_mobile_plugin(
                    "listFolder",
                    FolderListArgs {
                        uri: folder_uri,
                        sub_path,
                    },
                )
                .map_err(map_home_invoke_err)?;
            Ok(resp.entries)
        }

        fn rename_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
            let resp: UriResp = self
                .handle
                .run_mobile_plugin("renameDocument", NameArgs { uri, new_name })
                .map_err(map_home_invoke_err)?;
            Ok(resp.uri)
        }

        fn copy_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
            let resp: UriResp = self
                .handle
                .run_mobile_plugin("copyDocument", NameArgs { uri, new_name })
                .map_err(map_home_invoke_err)?;
            Ok(resp.uri)
        }

        fn delete_document(&self, uri: &str) -> Result<(), NativeHomeError> {
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin("deleteDocument", UriArgs { uri })
                .map_err(map_home_invoke_err)?;
            Ok(())
        }

        fn share_files(&self, uris: &[String]) -> Result<(), NativeHomeError> {
            if uris.is_empty() {
                return Err(NativeHomeError::new(
                    NativeHomeErrorKind::InvalidArgument,
                    "nothing to share",
                ));
            }
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin("shareFiles", UrisArgs { uris })
                .map_err(map_home_invoke_err)?;
            Ok(())
        }

        fn take_incoming_batch(&self) -> Option<NativeIncomingBatch> {
            self.handle
                .run_mobile_plugin::<BatchResp>("takePendingIncomingBatch", ())
                .ok()
                .and_then(|r| r.batch)
        }

        fn set_keep_screen_on(&self, on: bool) -> Result<(), NativeHomeError> {
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin("setKeepScreenOn", KeepScreenOnArgs { on })
                .map_err(map_home_invoke_err)?;
            Ok(())
        }

        fn set_app_theme(&self, theme: &str) -> Result<(), NativeHomeError> {
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin("setAppTheme", AppThemeArgs { theme })
                .map_err(map_home_invoke_err)?;
            Ok(())
        }

        fn input_access(&self) -> InputAccess {
            self.handle
                .run_mobile_plugin("inputAccess", ())
                .unwrap_or_default()
        }

        #[cfg(target_os = "android")]
        fn play_update_status(&self) -> PlayUpdateStatus {
            self.handle
                .run_mobile_plugin("playUpdateStatus", ())
                .unwrap_or_default()
        }

        #[cfg(target_os = "android")]
        fn start_play_update(&self) -> Result<(), NativeHomeError> {
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin("startPlayUpdate", ())
                .map_err(map_home_invoke_err)?;
            Ok(())
        }

        #[cfg(target_os = "ios")]
        fn store_region(&self) -> Option<String> {
            #[derive(Deserialize)]
            struct Region {
                region: Option<String>,
            }
            self.handle
                .run_mobile_plugin::<Region>("storeRegion", ())
                .ok()
                .and_then(|r| r.region)
        }

        fn clipboard_text(&self, text: Option<&str>) -> Result<String, String> {
            #[derive(Deserialize)]
            struct ClipboardText {
                text: String,
            }
            let result: ClipboardText = self
                .handle
                .run_mobile_plugin("clipboardText", serde_json::json!({ "text": text }))
                .map_err(|err| err.to_string())?;
            Ok(result.text)
        }

        fn open_external_url(&self, url: &str) -> Result<(), NativeHomeError> {
            // Refused here too, so a bad URL never reaches the native side.
            if !is_openable_external_url(url) {
                return Err(NativeHomeError::new(
                    NativeHomeErrorKind::InvalidArgument,
                    "only http, https, and mailto URLs are opened",
                ));
            }
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin("openExternalUrl", UrlArgs { url })
                .map_err(map_home_invoke_err)?;
            Ok(())
        }

        fn native_dirs(&self) -> Result<NativeDirs, NativeHomeError> {
            self.handle
                .run_mobile_plugin("getNativeDirs", ())
                .map_err(map_home_invoke_err)
        }

        fn print_pdf_from_path(&self, path: &Path, job_name: &str) -> Result<(), NativeFsError> {
            let path = path_arg(path)?;
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin("printPdfFromPath", PrintPathArgs { path, job_name })
                .map_err(map_invoke_err)?;
            Ok(())
        }

        fn share_file_from_path(
            &self,
            path: &Path,
            suggested_name: &str,
            mime: &str,
        ) -> Result<(), NativeFsError> {
            let path = path_arg(path)?;
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin(
                    "shareFileFromPath",
                    SharePathArgs {
                        path,
                        suggested_name,
                        mime,
                    },
                )
                .map_err(map_invoke_err)?;
            Ok(())
        }

        fn render_pdf_thumbnail(
            &self,
            src_path: &Path,
            dest_png_path: &Path,
            max_px: u32,
        ) -> Result<bool, NativeFsError> {
            let src_path = path_arg(src_path)?;
            let dest_path = path_arg(dest_png_path)?;
            let resp: RenderPdfThumbResp = self
                .handle
                .run_mobile_plugin(
                    "renderPdfThumbnail",
                    RenderPdfThumbArgs {
                        src_path,
                        dest_path,
                        max_px,
                    },
                )
                .map_err(map_invoke_err)?;
            Ok(resp.rendered)
        }

        // Whole-device document access (decision 0218) exists on Android only; iOS keeps the
        // trait defaults (unsupported, empty list).
        #[cfg(target_os = "android")]
        fn device_docs_access(&self) -> DeviceDocsAccess {
            self.handle
                .run_mobile_plugin("deviceDocsAccess", ())
                .unwrap_or(DeviceDocsAccess::UNSUPPORTED)
        }

        #[cfg(target_os = "android")]
        fn request_device_docs_access(&self) -> DeviceDocsAccess {
            self.handle
                .run_mobile_plugin("requestDeviceDocsAccess", ())
                .unwrap_or_else(|_| self.device_docs_access())
        }

        #[cfg(target_os = "android")]
        fn list_device_docs(
            &self,
            exts: &[String],
        ) -> Result<Vec<NativeDeviceDoc>, NativeHomeError> {
            let resp: DeviceDocsResp = self
                .handle
                .run_mobile_plugin("listDeviceDocs", PickArgs { exts })
                .map_err(map_home_invoke_err)?;
            Ok(resp.docs)
        }

        fn walk_folder_tree(
            &self,
            folder_uri: &str,
            sub_path: &[String],
            exts: &[String],
        ) -> Result<Vec<NativeWalkedFile>, NativeHomeError> {
            let resp: WalkFolderTreeResp = self
                .handle
                .run_mobile_plugin(
                    "walkFolderTree",
                    WalkFolderTreeArgs {
                        uri: folder_uri,
                        sub_path,
                        exts,
                    },
                )
                .map_err(map_home_invoke_err)?;
            Ok(resp.files)
        }

        #[cfg(target_os = "ios")]
        fn extract_pdf_pages(
            &self,
            src_path: &Path,
        ) -> Result<Option<NativePdfTextResult>, NativeFsError> {
            let path = path_arg(src_path)?;
            let resp: NativePdfTextResult = self
                .handle
                .run_mobile_plugin("extractPdfPages", PathOnlyArgs { path })
                .map_err(map_invoke_err)?;
            Ok(Some(resp))
        }

        #[cfg(target_os = "ios")]
        fn exclude_from_backup(&self, path: &Path) -> Result<(), NativeFsError> {
            let path = path_arg(path)?;
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin("excludeFromBackup", PathOnlyArgs { path })
                .map_err(map_invoke_err)?;
            Ok(())
        }
    }

    #[cfg(target_os = "android")]
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct DeviceDocsResp {
        #[serde(default)]
        docs: Vec<NativeDeviceDoc>,
    }

    pub struct MobilePluginAuthBridge<R: Runtime> {
        handle: PluginHandle<R>,
    }

    impl<R: Runtime> MobilePluginAuthBridge<R> {
        pub fn new(handle: PluginHandle<R>) -> Self {
            Self { handle }
        }
    }

    impl<R: Runtime> NativeAuthBridge for MobilePluginAuthBridge<R> {
        fn get_or_create_master_key(&self) -> Result<[u8; 32], String> {
            let resp: MasterKeyResp = self
                .handle
                .run_mobile_plugin("getOrCreateMasterKey", ())
                .map_err(|e| e.to_string())?;
            let decoded = B64.decode(&resp.key_base64).map_err(|e| e.to_string())?;
            let arr: [u8; 32] = decoded
                .try_into()
                .map_err(|_| "native keystore master key must be 32 bytes".to_string())?;
            Ok(arr)
        }

        fn launch_auth_browser(
            &self,
            auth_url: &str,
            callback_scheme: &str,
        ) -> Result<(), String> {
            let _: serde_json::Value = self
                .handle
                .run_mobile_plugin(
                    "launchAuthBrowser",
                    LaunchAuthArgs {
                        auth_url,
                        callback_scheme,
                    },
                )
                .map_err(|e| e.to_string())?;
            Ok(())
        }
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct LaunchScannerArgs<'a> {
        dest_dir: &'a str,
        start_index: u32,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct LaunchScannerResp {
        #[serde(default)]
        pages: Vec<ScannedPageFile>,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct RecognizeTextArgs<'a> {
        image_path: &'a str,
        preferred_langs: &'a [String],
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct RecognizeTextResp {
        #[serde(default)]
        lines: Vec<NativeOcrLine>,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct LaunchBookCameraArgs<'a> {
        draft_id: &'a str,
        incoming_dir: &'a str,
        settings: &'a BookCameraSettings,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct LaunchBookCameraResp {
        #[serde(default)]
        captured_count: u32,
        #[serde(default)]
        cancelled: bool,
    }

    fn map_scan_invoke_err(err: impl std::fmt::Display) -> NativeScanError {
        let msg = err.to_string();
        let kind = if msg.contains("USER_CANCELLED") || msg.contains("cancelled") {
            NativeScanErrorKind::UserCancelled
        } else if msg.contains("PERMISSION_DENIED") || msg.contains("SecurityException") {
            NativeScanErrorKind::PermissionDenied
        } else if msg.contains("OFFLINE_MODEL_REQUIRED") {
            NativeScanErrorKind::OfflineModelRequired
        } else if msg.contains("UNSUPPORTED") {
            NativeScanErrorKind::Unsupported
        } else if msg.contains("IO_ERROR") {
            NativeScanErrorKind::IoError
        } else {
            NativeScanErrorKind::InternalError
        };
        NativeScanError::new(kind, msg)
    }

    pub struct MobilePluginScanBridge<R: Runtime> {
        handle: PluginHandle<R>,
    }

    impl<R: Runtime> MobilePluginScanBridge<R> {
        pub fn new(handle: PluginHandle<R>) -> Self {
            Self { handle }
        }
    }

    impl<R: Runtime> NativeScanBridge for MobilePluginScanBridge<R> {
        fn check_capability(&self) -> Result<ScanCapability, NativeScanError> {
            self.handle
                .run_mobile_plugin("checkCapability", ())
                .map_err(map_scan_invoke_err)
        }

        fn launch_scanner(
            &self,
            dest_dir: &Path,
            start_index: u32,
        ) -> Result<Vec<ScannedPageFile>, NativeScanError> {
            let dest_dir = dest_dir.to_str().ok_or_else(|| {
                NativeScanError::new(NativeScanErrorKind::IoError, "non-UTF-8 scan directory path")
            })?;
            let resp: LaunchScannerResp = self
                .handle
                .run_mobile_plugin(
                    "launchScanner",
                    LaunchScannerArgs {
                        dest_dir,
                        start_index,
                    },
                )
                .map_err(map_scan_invoke_err)?;
            Ok(resp.pages)
        }

        fn recognize_text(
            &self,
            image_path: &Path,
            preferred_langs: &[String],
        ) -> Result<Vec<NativeOcrLine>, NativeScanError> {
            let image_path = image_path.to_str().ok_or_else(|| {
                NativeScanError::new(NativeScanErrorKind::IoError, "non-UTF-8 scan image path")
            })?;
            let resp: RecognizeTextResp = self
                .handle
                .run_mobile_plugin(
                    "recognizeText",
                    RecognizeTextArgs {
                        image_path,
                        preferred_langs,
                    },
                )
                .map_err(map_scan_invoke_err)?;
            Ok(resp.lines)
        }

        fn launch_book_camera(
            &self,
            request: &BookCameraLaunchRequest,
        ) -> Result<BookCameraLaunchOutcome, NativeScanError> {
            let incoming_dir = request.incoming_dir.to_str().ok_or_else(|| {
                NativeScanError::new(
                    NativeScanErrorKind::IoError,
                    "non-UTF-8 book camera incoming directory path",
                )
            })?;
            let resp: LaunchBookCameraResp = self
                .handle
                .run_mobile_plugin(
                    "launchBookCamera",
                    LaunchBookCameraArgs {
                        draft_id: &request.draft_id,
                        incoming_dir,
                        settings: &request.settings,
                    },
                )
                .map_err(map_scan_invoke_err)?;
            Ok(BookCameraLaunchOutcome {
                captured_count: resp.captured_count,
                cancelled: resp.cancelled,
            })
        }
    }

    #[derive(Serialize)]
    struct RecorderEventArgs {
        event: String,
    }

    #[derive(Serialize)]
    struct SessionArgs<'a> {
        session: &'a str,
    }

    #[derive(Serialize)]
    struct MeterArgs<'a> {
        on: bool,
        microphone: Option<&'a str>,
    }

    // An iPhone build without voice notes has the host stub instead.
    #[cfg_attr(not(ieum_voice), allow(dead_code))]
    pub struct MobilePluginRecorderBridge<R: Runtime> {
        handle: PluginHandle<R>,
    }

    impl<R: Runtime> MobilePluginRecorderBridge<R> {
        pub fn new(handle: PluginHandle<R>) -> Self {
            Self { handle }
        }

        fn call<T: serde::de::DeserializeOwned>(
            &self,
            command: &str,
            args: impl Serialize,
        ) -> Result<T, RecorderRefusal> {
            self.handle
                .run_mobile_plugin(command, args)
                .map_err(|e| RecorderRefusal::from_message(&e.to_string()))
        }
    }

    impl<R: Runtime> NativeRecorderBridge for MobilePluginRecorderBridge<R> {
        fn state(&self) -> Result<RecorderState, RecorderRefusal> {
            self.call("state", ())
        }

        fn begin(&self, what: &BeginRecording) -> Result<(), RecorderRefusal> {
            self.call("begin", what)
        }

        fn send(&self, request: RecorderRequest) -> Result<(), RecorderRefusal> {
            let event = request.event().to_string();
            self.call("send", RecorderEventArgs { event })
        }

        fn recover(&self, session: &str) -> Result<serde_json::Value, RecorderRefusal> {
            self.call("recover", SessionArgs { session })
        }

        fn meter(&self, on: bool, microphone: Option<&str>) -> Result<(), RecorderRefusal> {
            self.call("meter", MeterArgs { on, microphone })
        }

        fn open_settings(&self) -> Result<(), RecorderRefusal> {
            self.call("openSettings", ())
        }
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct HearArgs<'a> {
        job: Option<String>,
        wifi_only: Option<bool>,
        language: Option<&'a str>,
    }

    #[derive(Serialize)]
    struct StopHearingArgs<'a> {
        session: Option<&'a str>,
    }

    #[cfg_attr(not(ieum_voice), allow(dead_code))]
    pub struct MobilePluginHearingBridge<R: Runtime> {
        handle: PluginHandle<R>,
    }

    impl<R: Runtime> MobilePluginHearingBridge<R> {
        pub fn new(handle: PluginHandle<R>) -> Self {
            Self { handle }
        }

        fn call<T: serde::de::DeserializeOwned>(
            &self,
            command: &str,
            args: impl Serialize,
        ) -> Result<T, HearRefusal> {
            self.handle
                .run_mobile_plugin(command, args)
                .map_err(|e| HearRefusal::from_message(&e.to_string()))
        }
    }

    impl<R: Runtime> NativeHearingBridge for MobilePluginHearingBridge<R> {
        fn state(&self) -> Result<HearingState, HearRefusal> {
            self.call("state", ())
        }

        fn hear(
            &self,
            note: Option<&HearNote>,
            fetch: Option<FetchModels>,
            app_language: Option<&str>,
        ) -> Result<(), HearRefusal> {
            let job = note
                .map(serde_json::to_string)
                .transpose()
                .map_err(|_| HearRefusal::Damaged)?;
            let args = HearArgs {
                job,
                wifi_only: fetch.map(|f| f.wifi_only),
                language: app_language,
            };
            self.call("hear", args)
        }

        fn stop(&self, session: Option<&str>) -> Result<(), HearRefusal> {
            self.call("stop", StopHearingArgs { session })
        }

        fn remove_models(&self) -> Result<(), HearRefusal> {
            self.call("removeModels", ())
        }
    }
}

/// Managed wrapper holding the platform-selected native file bridge.
pub struct MobileFileBridgeHandle {
    pub file_bridge: Arc<dyn NativeFileBridge>,
}

/// Managed wrapper holding the platform-selected native auth/keystore bridge.
pub struct MobileAuthBridgeHandle {
    pub auth_bridge: Arc<dyn NativeAuthBridge>,
}

/// Managed wrapper holding the platform-selected native document scan and OCR bridge.
pub struct MobileScanBridgeHandle {
    pub scan_bridge: Arc<dyn NativeScanBridge>,
}

/// Managed wrapper holding the platform-selected native voice recorder bridge.
pub struct MobileRecorderBridgeHandle {
    pub recorder_bridge: Arc<dyn NativeRecorderBridge>,
}

/// Managed wrapper holding the platform-selected native bridge that writes voice notes down.
pub struct MobileHearingBridgeHandle {
    pub hearing_bridge: Arc<dyn NativeHearingBridge>,
}

/// Managed wrapper holding the platform-selected native bridge that opens sound files.
pub struct MobileSoundsBridgeHandle {
    pub sounds_bridge: Arc<dyn NativeSoundsBridge>,
}

/// What the iPhone copies picked sounds with: the file plugin, from `init_file()` for `init_sounds()`.
#[cfg(all(target_os = "ios", ieum_voice))]
struct SoundCopies {
    copies: crate::sounds::Copies,
    stop_copies: Arc<dyn Fn(&std::path::Path) + Send + Sync>,
}

/// Returns the active file/share bridge registered by `init_file()`, or a host stub in tests.
pub fn resolve_file_bridge<R: Runtime>(app: &AppHandle<R>) -> Arc<dyn NativeFileBridge> {
    app.try_state::<MobileFileBridgeHandle>()
        .map(|s| s.file_bridge.clone())
        .unwrap_or_else(|| Arc::new(HostFileBridge::new()))
}

/// Returns the active keystore/auth browser bridge registered by `init_auth()`, or a host stub in tests.
pub fn resolve_auth_bridge<R: Runtime>(app: &AppHandle<R>) -> Arc<dyn NativeAuthBridge> {
    app.try_state::<MobileAuthBridgeHandle>()
        .map(|s| s.auth_bridge.clone())
        .unwrap_or_else(|| Arc::new(HostAuthBridge::default()))
}

/// Returns the active document scan/OCR bridge registered by `init_scan()`, or a host stub in tests.
pub fn resolve_scan_bridge<R: Runtime>(app: &AppHandle<R>) -> Arc<dyn NativeScanBridge> {
    app.try_state::<MobileScanBridgeHandle>()
        .map(|s| s.scan_bridge.clone())
        .unwrap_or_else(|| Arc::new(HostScanBridge::new()))
}

/// Returns the active voice recorder bridge registered by `init_voice()`, or a host stub in tests.
pub fn resolve_recorder_bridge<R: Runtime>(app: &AppHandle<R>) -> Arc<dyn NativeRecorderBridge> {
    app.try_state::<MobileRecorderBridgeHandle>()
        .map(|s| s.recorder_bridge.clone())
        .unwrap_or_else(|| Arc::new(HostRecorderBridge::default()))
}

/// Returns the active bridge registered by `init_hearing()`, or a host stub in tests.
pub fn resolve_hearing_bridge<R: Runtime>(app: &AppHandle<R>) -> Arc<dyn NativeHearingBridge> {
    app.try_state::<MobileHearingBridgeHandle>()
        .map(|s| s.hearing_bridge.clone())
        .unwrap_or_else(|| Arc::new(HostHearingBridge::default()))
}

/// Returns the active bridge registered by `init_sounds()`, or a host stub in tests.
pub fn resolve_sounds_bridge<R: Runtime>(app: &AppHandle<R>) -> Arc<dyn NativeSoundsBridge> {
    app.try_state::<MobileSoundsBridgeHandle>()
        .map(|s| s.sounds_bridge.clone())
        .unwrap_or_else(|| Arc::new(HostSoundsBridge::default()))
}

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_ieum_file);
#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_ieum_auth);
#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_ieum_scan);
#[cfg(all(target_os = "ios", ieum_voice))]
tauri::ios_plugin_binding!(init_plugin_ieum_voice);
#[cfg(all(target_os = "ios", ieum_voice))]
tauri::ios_plugin_binding!(init_plugin_ieum_hearing);
// What the speech engine in `hear/` and the decoder in `voice/` need from the system. A Rust library
// cannot tell Xcode that, so the request travels inside this object.
#[cfg(all(target_os = "ios", ieum_voice))]
core::arch::global_asm!(
    ".linker_option \"-lc++\"",
    ".linker_option \"-framework\", \"Accelerate\"",
    ".linker_option \"-framework\", \"AudioToolbox\""
);

/// Initializes the native OS file/SAF/FileProvider bridge plugin (`ieum-file`).
/// Must be registered under its own plugin name so Android/iOS `PluginManager`
/// keeps both `IeumFilePlugin` and `IeumAuthPlugin` registered simultaneously.
pub fn init_file<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ieum-file")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let file_bridge: Arc<dyn NativeFileBridge> = {
                let file_handle =
                    api.register_android_plugin("com.ieumoffice.mobile.plugin", "IeumFilePlugin")?;
                Arc::new(mobile_bridge::MobilePluginFileBridge::new(file_handle))
            };
            #[cfg(target_os = "ios")]
            let file_bridge: Arc<dyn NativeFileBridge> = {
                let file_handle = api.register_ios_plugin(init_plugin_ieum_file)?;
                #[cfg(ieum_voice)]
                app.manage(SoundCopies {
                    copies: mobile_bridge::sound_copies(file_handle.clone()),
                    stop_copies: mobile_bridge::sound_copies_end(file_handle.clone()),
                });
                Arc::new(mobile_bridge::MobilePluginFileBridge::new(file_handle))
            };
            #[cfg(not(mobile))]
            let file_bridge: Arc<dyn NativeFileBridge> = {
                let _ = api;
                Arc::new(HostFileBridge::new())
            };
            app.manage(MobileFileBridgeHandle { file_bridge });
            Ok(())
        })
        .build()
}

/// Initializes the native OS Keystore/Keychain and Custom Tabs auth plugin (`ieum-auth`).
pub fn init_auth<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ieum-auth")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let auth_bridge: Arc<dyn NativeAuthBridge> = {
                let auth_handle =
                    api.register_android_plugin("com.ieumoffice.mobile.plugin", "IeumAuthPlugin")?;
                Arc::new(mobile_bridge::MobilePluginAuthBridge::new(auth_handle))
            };
            #[cfg(target_os = "ios")]
            let auth_bridge: Arc<dyn NativeAuthBridge> = {
                let auth_handle = api.register_ios_plugin(init_plugin_ieum_auth)?;
                Arc::new(mobile_bridge::MobilePluginAuthBridge::new(auth_handle))
            };
            #[cfg(not(mobile))]
            let auth_bridge: Arc<dyn NativeAuthBridge> = {
                let _ = api;
                Arc::new(HostAuthBridge::default())
            };
            app.manage(MobileAuthBridgeHandle { auth_bridge });
            Ok(())
        })
        .build()
}

/// Initializes the native document scanner and on-device OCR plugin (`ieum-scan`).
pub fn init_scan<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ieum-scan")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let scan_bridge: Arc<dyn NativeScanBridge> = {
                let scan_handle =
                    api.register_android_plugin("com.ieumoffice.mobile.plugin", "IeumScanPlugin")?;
                Arc::new(mobile_bridge::MobilePluginScanBridge::new(scan_handle))
            };
            #[cfg(target_os = "ios")]
            let scan_bridge: Arc<dyn NativeScanBridge> = {
                let scan_handle = api.register_ios_plugin(init_plugin_ieum_scan)?;
                Arc::new(mobile_bridge::MobilePluginScanBridge::new(scan_handle))
            };
            #[cfg(not(mobile))]
            let scan_bridge: Arc<dyn NativeScanBridge> = {
                let _ = api;
                Arc::new(HostScanBridge::new())
            };
            app.manage(MobileScanBridgeHandle { scan_bridge });
            Ok(())
        })
        .build()
}

/// Initializes the voice note recorder plugin (`ieum-voice`). A build without voice notes
/// (`voice-release.json`) answers that it is not available.
pub fn init_voice<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ieum-voice")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let recorder_bridge: Arc<dyn NativeRecorderBridge> = {
                let handle = api.register_android_plugin(
                    "com.ieumoffice.mobile.plugin.voice",
                    "IeumVoicePlugin",
                )?;
                Arc::new(mobile_bridge::MobilePluginRecorderBridge::new(handle))
            };
            #[cfg(all(target_os = "ios", ieum_voice))]
            let recorder_bridge: Arc<dyn NativeRecorderBridge> = {
                let handle = api.register_ios_plugin(init_plugin_ieum_voice)?;
                Arc::new(mobile_bridge::MobilePluginRecorderBridge::new(handle))
            };
            #[cfg(not(any(target_os = "android", all(target_os = "ios", ieum_voice))))]
            let recorder_bridge: Arc<dyn NativeRecorderBridge> = {
                let _ = api;
                Arc::new(HostRecorderBridge::default())
            };
            app.manage(MobileRecorderBridgeHandle { recorder_bridge });
            Ok(())
        })
        .build()
}

/// Initializes the plugin that writes voice notes down (`ieum-voice-hearing`). A build without voice
/// notes, and a phone that cannot, answer that it is not available.
pub fn init_hearing<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ieum-voice-hearing")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let hearing_bridge: Arc<dyn NativeHearingBridge> = {
                let handle = api.register_android_plugin(
                    "com.ieumoffice.mobile.plugin.voice",
                    "IeumHearingPlugin",
                )?;
                Arc::new(mobile_bridge::MobilePluginHearingBridge::new(handle))
            };
            #[cfg(all(target_os = "ios", ieum_voice))]
            let hearing_bridge: Arc<dyn NativeHearingBridge> = {
                let handle = api.register_ios_plugin(init_plugin_ieum_hearing)?;
                Arc::new(mobile_bridge::MobilePluginHearingBridge::new(handle))
            };
            #[cfg(not(any(target_os = "android", all(target_os = "ios", ieum_voice))))]
            let hearing_bridge: Arc<dyn NativeHearingBridge> = {
                let _ = api;
                Arc::new(HostHearingBridge::default())
            };
            app.manage(MobileHearingBridgeHandle { hearing_bridge });
            Ok(())
        })
        .build()
}

/// Initializes the plugin that opens sound files (`ieum-voice-sounds`). A build without voice notes
/// answers that it is not available.
pub fn init_sounds<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ieum-voice-sounds")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let sounds_bridge: Arc<dyn NativeSoundsBridge> = {
                let handle = api.register_android_plugin(
                    "com.ieumoffice.mobile.plugin.voice",
                    "IeumSoundsPlugin",
                )?;
                Arc::new(android_sounds::AndroidSoundsBridge::new(handle))
            };
            #[cfg(all(target_os = "ios", ieum_voice))]
            let sounds_bridge: Arc<dyn NativeSoundsBridge> = {
                let _ = api;
                let with = app.state::<SoundCopies>();
                Arc::new(crate::sounds::LinkedSoundsBridge {
                    copies: with.copies.clone(),
                    stop_copies: with.stop_copies.clone(),
                })
            };
            #[cfg(not(any(target_os = "android", all(target_os = "ios", ieum_voice))))]
            let sounds_bridge: Arc<dyn NativeSoundsBridge> = {
                let _ = api;
                Arc::new(HostSoundsBridge::default())
            };
            app.manage(MobileSoundsBridgeHandle { sounds_bridge });
            Ok(())
        })
        .build()
}

#[cfg(target_os = "android")]
mod android_sounds {
    use crate::sounds::{
        Answer, NativeSoundsBridge, Prepared, Progress, SoundRefusal, SoundStretch, read_answer,
        read_done,
    };
    use serde::{Deserialize, Serialize};
    use std::path::Path;
    use tauri::{Runtime, plugin::PluginHandle};

    pub struct AndroidSoundsBridge<R: Runtime> {
        handle: PluginHandle<R>,
    }

    #[derive(Deserialize)]
    struct Said {
        text: String,
    }

    #[derive(Serialize)]
    struct CopyArgs<'a> {
        uri: &'a str,
        to: &'a Path,
        spare: u64,
    }

    #[derive(Serialize)]
    struct FolderArgs<'a> {
        folder: &'a Path,
    }

    #[derive(Serialize)]
    struct PlayArgs<'a> {
        data: &'a Path,
        what: String,
        to: &'a Path,
    }

    impl<R: Runtime> AndroidSoundsBridge<R> {
        pub fn new(handle: PluginHandle<R>) -> Self {
            Self { handle }
        }

        fn ask(&self, command: &str, args: impl Serialize) -> Answer<String> {
            let said = self.handle.run_mobile_plugin::<Said>(command, args);
            said.map(|s| s.text).map_err(|_| SoundRefusal::Failed)
        }
    }

    impl<R: Runtime> NativeSoundsBridge for AndroidSoundsBridge<R> {
        fn ready(&self) -> Answer<()> {
            let said = self.handle.run_mobile_plugin::<serde_json::Value>("ready", ());
            said.map(drop).map_err(|_| SoundRefusal::NotAvailable)
        }

        fn copy(&self, uri: &str, to: &Path, spare: u64) -> Answer<u64> {
            read_answer(&self.ask("copy", CopyArgs { uri, to, spare })?)
        }

        fn stop_copy(&self, to: &Path) {
            let (uri, spare) = ("", 0);
            let args = CopyArgs { uri, to, spare };
            let _ = self.handle.run_mobile_plugin::<serde_json::Value>("stopCopy", args);
        }

        fn prepare(&self, folder: &Path) -> Answer<Prepared> {
            read_answer(&self.ask("prepare", FolderArgs { folder })?)
        }

        fn progress(&self) -> Progress {
            let said = self.ask("progress", ()).unwrap_or_default();
            serde_json::from_str(&said).unwrap_or_default()
        }

        fn stop(&self, folder: &Path) {
            let args = FolderArgs { folder };
            let _ = self.handle.run_mobile_plugin::<serde_json::Value>("stop", args);
        }

        fn play(&self, data: &Path, what: &SoundStretch, to: &Path) -> Answer<()> {
            let what = serde_json::to_string(what).map_err(|_| SoundRefusal::Failed)?;
            read_done(&self.ask("play", PlayArgs { data, what, to })?)
        }
    }
}
