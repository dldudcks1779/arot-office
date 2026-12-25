//! Native document scanner and on-device OCR bridge trait plus host test double.
//!
//! Android uses Google ML Kit Document Scanner and Korean Text Recognition v2 (lazy-initialized
//! only when the user invokes scanning or OCR). iOS uses Apple's built-in VisionKit, Vision, and
//! AVFoundation frameworks.

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Device scan and on-device OCR capability snapshot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanCapability {
    /// `"android"`, `"ios"`, or `"desktop"`.
    pub platform: String,
    pub scanner_supported: bool,
    pub ocr_supported: bool,
    /// True on Android (Korean v2 module) and iOS 16+ (Vision Revision 3); false on iOS 15.
    pub korean_ocr_supported: bool,
    /// True on Android where Google ML Kit is used; false on iOS.
    pub uses_ml_kit: bool,
    /// True when the device has at least one camera suitable for capture.
    #[serde(default)]
    pub has_camera: bool,
    /// Reason when `scanner_supported` is false:
    /// `"permissionDenied" | "noCamera" | "noGooglePlayServices" | "lowMemory" | "unsupportedPlatform"`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unavailable_reason: Option<String>,
}

impl Default for ScanCapability {
    fn default() -> Self {
        Self {
            platform: "desktop".to_string(),
            scanner_supported: false,
            ocr_supported: false,
            korean_ocr_supported: false,
            uses_ml_kit: false,
            has_camera: false,
            unavailable_reason: Some("unsupportedPlatform".to_string()),
        }
    }
}

/// One scanned page written into the caller-provided session directory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedPageFile {
    pub file_name: String,
    pub width: u32,
    pub height: u32,
    pub thumb_base64: String,
}

/// Normalized bottom-left bounding box `[0..1]` in upright display orientation.
/// Matches `apps/pdf/src/shared/ocr-bake.ts`'s `NormalizedOcrLine.box`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeOcrBox {
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
}

/// One recognized text line in upright display orientation.
/// Matches `apps/pdf/src/shared/ocr-bake.ts`'s `NormalizedOcrLine`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeOcrLine {
    pub text: String,
    #[serde(rename = "box")]
    pub box_rect: NativeOcrBox,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confidence: Option<f64>,
}

/// Page layout selection for native book camera capture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BookCameraLayout {
    Single,
    #[default]
    Spread,
    Auto,
}

/// Trigger mode for native book camera capture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BookCameraCaptureMode {
    #[default]
    PageTurn,
    Interval,
    Manual,
}

/// Reading order for two-page spreads in native book camera capture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BookSpreadOrder {
    #[default]
    LeftFirst,
    RightFirst,
}

fn default_book_camera_interval_sec() -> u32 {
    5
}

fn default_true() -> bool {
    true
}

/// Initial capture settings passed when opening the native book camera.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookCameraSettings {
    #[serde(default)]
    pub layout: BookCameraLayout,
    #[serde(default)]
    pub capture_mode: BookCameraCaptureMode,
    /// Interval in seconds when `capture_mode == Interval` (default: 5).
    #[serde(default = "default_book_camera_interval_sec")]
    pub interval_sec: u32,
    #[serde(default = "default_true")]
    pub finger_removal: bool,
    #[serde(default)]
    pub spread_order: BookSpreadOrder,
    /// Flash starts off and is not persisted across sessions.
    #[serde(default)]
    pub flash: bool,
}

impl Default for BookCameraSettings {
    fn default() -> Self {
        Self {
            layout: BookCameraLayout::Spread,
            capture_mode: BookCameraCaptureMode::PageTurn,
            interval_sec: default_book_camera_interval_sec(),
            finger_removal: true,
            spread_order: BookSpreadOrder::LeftFirst,
            flash: false,
        }
    }
}

/// Launch request passed to [`NativeScanBridge::launch_book_camera`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookCameraLaunchRequest {
    pub draft_id: String,
    pub incoming_dir: PathBuf,
    #[serde(default)]
    pub settings: BookCameraSettings,
}

/// Result returned when the native book camera screen closes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookCameraLaunchOutcome {
    /// Number of captured originals written into `incoming_dir`.
    pub captured_count: u32,
    /// True when the user cancelled or left without finishing.
    pub cancelled: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeScanErrorKind {
    UserCancelled,
    PermissionDenied,
    Unsupported,
    OfflineModelRequired,
    IoError,
    InternalError,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NativeScanError {
    pub kind: NativeScanErrorKind,
    pub detail: String,
}

impl NativeScanError {
    pub fn new(kind: NativeScanErrorKind, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
        }
    }
}

impl std::fmt::Display for NativeScanError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{:?}: {}", self.kind, self.detail)
    }
}

impl std::error::Error for NativeScanError {}

/// Converts an Android top-left pixel bounding box `(left, top, right, bottom)` in upright
/// display coordinates into a clamped bottom-left `[0..1]` box. Returns `None` for invalid sizes
/// or degenerate boxes.
pub fn normalize_android_box(
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
    display_width: f64,
    display_height: f64,
) -> Option<NativeOcrBox> {
    if display_width <= 0.0 || display_height <= 0.0 {
        return None;
    }
    let x0 = (left / display_width).clamp(0.0, 1.0);
    let x1 = (right / display_width).clamp(0.0, 1.0);
    let y0 = (1.0 - bottom / display_height).clamp(0.0, 1.0);
    let y1 = (1.0 - top / display_height).clamp(0.0, 1.0);
    if x1 <= x0 || y1 <= y0 {
        return None;
    }
    Some(NativeOcrBox { x0, y0, x1, y1 })
}

/// Native bridge implemented by Android Kotlin (`IeumScanPlugin`), iOS Swift (`IeumScanPlugin`),
/// and `HostScanBridge` for desktop unit tests.
pub trait NativeScanBridge: Send + Sync {
    fn check_capability(&self) -> Result<ScanCapability, NativeScanError>;

    /// Launches the OS document scanner and writes captured JPEGs into `dest_dir`, numbering from
    /// `start_index` (`page-001.jpg`, ...).
    fn launch_scanner(
        &self,
        dest_dir: &Path,
        start_index: u32,
    ) -> Result<Vec<ScannedPageFile>, NativeScanError>;

    /// Runs on-device OCR on the image at `image_path` and returns normalized bottom-left lines.
    fn recognize_text(
        &self,
        image_path: &Path,
        preferred_langs: &[String],
    ) -> Result<Vec<NativeOcrLine>, NativeScanError>;

    /// Launches the native book camera screen, writing captured originals into
    /// `request.incoming_dir` for draft `request.draft_id`.
    fn launch_book_camera(
        &self,
        request: &BookCameraLaunchRequest,
    ) -> Result<BookCameraLaunchOutcome, NativeScanError>;
}

/// Queued mock page for `HostScanBridge`.
#[derive(Debug, Clone)]
pub struct MockScannedPage {
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub thumb_base64: String,
}

/// Queued mock book camera outcome for `HostScanBridge`.
#[derive(Debug, Clone, Default)]
pub struct MockBookCameraOutcome {
    pub captured_count: u32,
    pub cancelled: bool,
    /// Optional `(file_name, bytes)` pairs written into `request.incoming_dir`.
    pub files: Vec<(String, Vec<u8>)>,
}

/// In-memory host bridge for unit tests on desktop machines.
#[derive(Default)]
pub struct HostScanBridge {
    capability: Mutex<Option<ScanCapability>>,
    scanner_outcomes: Mutex<VecDeque<Result<Vec<MockScannedPage>, NativeScanError>>>,
    ocr_outcomes: Mutex<VecDeque<Result<Vec<NativeOcrLine>, NativeScanError>>>,
    ocr_calls: Mutex<Vec<(String, Vec<String>)>>,
    book_camera_outcomes: Mutex<VecDeque<Result<MockBookCameraOutcome, NativeScanError>>>,
    book_camera_calls: Mutex<Vec<BookCameraLaunchRequest>>,
}

impl HostScanBridge {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_capability(&self, cap: ScanCapability) {
        *self.capability.lock().unwrap() = Some(cap);
    }

    pub fn push_scanner_result(&self, result: Result<Vec<MockScannedPage>, NativeScanError>) {
        self.scanner_outcomes.lock().unwrap().push_back(result);
    }

    pub fn push_ocr_result(&self, result: Result<Vec<NativeOcrLine>, NativeScanError>) {
        self.ocr_outcomes.lock().unwrap().push_back(result);
    }

    pub fn recorded_ocr_calls(&self) -> Vec<(String, Vec<String>)> {
        self.ocr_calls.lock().unwrap().clone()
    }

    pub fn push_book_camera_result(
        &self,
        result: Result<MockBookCameraOutcome, NativeScanError>,
    ) {
        self.book_camera_outcomes.lock().unwrap().push_back(result);
    }

    pub fn recorded_book_camera_calls(&self) -> Vec<BookCameraLaunchRequest> {
        self.book_camera_calls.lock().unwrap().clone()
    }
}

impl NativeScanBridge for HostScanBridge {
    fn check_capability(&self) -> Result<ScanCapability, NativeScanError> {
        Ok(self.capability.lock().unwrap().clone().unwrap_or_default())
    }

    fn launch_scanner(
        &self,
        dest_dir: &Path,
        start_index: u32,
    ) -> Result<Vec<ScannedPageFile>, NativeScanError> {
        let next = self.scanner_outcomes.lock().unwrap().pop_front().ok_or_else(|| {
            NativeScanError::new(
                NativeScanErrorKind::Unsupported,
                "document scanner is not available on desktop host",
            )
        })?;
        let mock_pages = next?;
        std::fs::create_dir_all(dest_dir)
            .map_err(|e| NativeScanError::new(NativeScanErrorKind::IoError, e.to_string()))?;
        let mut out = Vec::new();
        for (offset, page) in mock_pages.into_iter().enumerate() {
            let page_num = start_index.saturating_add(offset as u32);
            let file_name = format!("page-{page_num:03}.jpg");
            let dest_path = dest_dir.join(&file_name);
            std::fs::write(&dest_path, &page.bytes)
                .map_err(|e| NativeScanError::new(NativeScanErrorKind::IoError, e.to_string()))?;
            out.push(ScannedPageFile {
                file_name,
                width: page.width,
                height: page.height,
                thumb_base64: page.thumb_base64,
            });
        }
        Ok(out)
    }

    fn recognize_text(
        &self,
        image_path: &Path,
        preferred_langs: &[String],
    ) -> Result<Vec<NativeOcrLine>, NativeScanError> {
        self.ocr_calls.lock().unwrap().push((
            image_path.to_string_lossy().to_string(),
            preferred_langs.to_vec(),
        ));
        if !image_path.exists() {
            return Err(NativeScanError::new(
                NativeScanErrorKind::IoError,
                "scan image file not found",
            ));
        }
        match self.ocr_outcomes.lock().unwrap().pop_front() {
            Some(result) => result,
            None => Ok(Vec::new()),
        }
    }

    fn launch_book_camera(
        &self,
        request: &BookCameraLaunchRequest,
    ) -> Result<BookCameraLaunchOutcome, NativeScanError> {
        self.book_camera_calls.lock().unwrap().push(request.clone());
        let next = self
            .book_camera_outcomes
            .lock()
            .unwrap()
            .pop_front()
            .ok_or_else(|| {
                NativeScanError::new(
                    NativeScanErrorKind::Unsupported,
                    "book camera is not available on desktop host",
                )
            })?;
        let mock = next?;
        if !mock.files.is_empty() {
            std::fs::create_dir_all(&request.incoming_dir)
                .map_err(|e| NativeScanError::new(NativeScanErrorKind::IoError, e.to_string()))?;
            for (name, bytes) in mock.files {
                let dest = request.incoming_dir.join(name);
                std::fs::write(&dest, bytes).map_err(|e| {
                    NativeScanError::new(NativeScanErrorKind::IoError, e.to_string())
                })?;
            }
        }
        Ok(BookCameraLaunchOutcome {
            captured_count: mock.captured_count,
            cancelled: mock.cancelled,
        })
    }
}
