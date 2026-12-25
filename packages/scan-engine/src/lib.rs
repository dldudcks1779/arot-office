//! Deterministic on-device document and book scan processing engine.
//!
//! Phase 1 provides perspective rectification, fine and 90-degree rotation,
//! EXIF orientation normalization, four look presets (original, clear, gray,
//! black-and-white), quality-based resizing/JPEG encoding, thumbnail
//! generation, classical document corner detection, and canonical cache keys.
//!
//! Phase 2 adds book scanning capabilities: real-time preview page boundary
//! detection with stability tracking, spine detection and two-page spread
//! splitting, automatic single/spread layout classification, model-free curved
//! page dewarping via text-line surface fitting, edge finger removal with
//! text-overlap detection, and duplicate-page detection.

mod bitmap;
mod codec;
mod detect;
mod dewarp;
mod duplicate;
mod finger;
mod geometry;
mod key;
mod live;
mod looks;
mod page_turn;
mod spine;
pub mod tuning;

use crate::bitmap::RgbBitmap;
use crate::looks::ProcessedPixels;
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Current serialized schema version for [`SourceSettings`] and [`PageSettings`].
pub const SETTINGS_FORMAT_VERSION: u32 = 1;

/// Maximum fine rotation angle in degrees (inclusive).
pub const MAX_FINE_ROTATION_DEG: f64 = 45.0;

/// Maximum long side in pixels for [`Quality::Balanced`].
pub const BALANCED_MAX_LONG_SIDE: u32 = 2400;
/// JPEG quality for [`Quality::Balanced`].
pub const BALANCED_JPEG_QUALITY: u8 = 85;

/// Maximum long side in pixels for [`Quality::Compact`].
pub const COMPACT_MAX_LONG_SIDE: u32 = 1600;
/// JPEG quality for [`Quality::Compact`].
pub const COMPACT_JPEG_QUALITY: u8 = 75;

/// JPEG quality used when [`Quality::Original`] requires re-encoding (e.g. rotated/cropped).
pub const ORIGINAL_REENCODE_JPEG_QUALITY: u8 = 92;

/// Default JPEG quality for [`thumbnail`].
pub const THUMBNAIL_JPEG_QUALITY: u8 = 80;

fn default_format_version() -> u32 {
    SETTINGS_FORMAT_VERSION
}

/// Processing kind for a captured source image.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceKind {
    #[default]
    Document,
    /// Accepted in Phase 1; book-specific dewarp and finger removal run in Phase 2.
    Book,
}

/// Finalized page layout for a source image.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PageLayout {
    #[default]
    Single,
    /// Accepted in Phase 1; two-page splitting runs in Phase 2.
    Spread,
}

/// Reading order for two-page spreads.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SpreadOrder {
    #[default]
    LeftFirst,
    RightFirst,
}

/// Normalized split line separating left and right pages in a spread (`0.0..=1.0`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitLine {
    pub top_x: f64,
    pub bottom_x: f64,
}

impl SplitLine {
    pub const fn vertical(x: f64) -> Self {
        Self {
            top_x: x,
            bottom_x: x,
        }
    }
}

/// Which region of a source image a page represents.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PagePart {
    #[default]
    Whole,
    /// Accepted in Phase 1; spread slicing runs in Phase 2.
    Left,
    /// Accepted in Phase 1; spread slicing runs in Phase 2.
    Right,
}

/// Visual appearance preset applied to a scanned page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Look {
    #[default]
    Original,
    Clear,
    Gray,
    Bw,
}

/// Output resolution and JPEG compression preset.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Quality {
    #[default]
    Original,
    Balanced,
    Compact,
}

/// Clockwise 90-degree rotation steps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Rotation90 {
    #[default]
    Deg0 = 0,
    Deg90 = 90,
    Deg180 = 180,
    Deg270 = 270,
}

impl Rotation90 {
    pub const fn degrees(self) -> u16 {
        self as u16
    }

    pub const fn from_degrees(deg: u16) -> Option<Self> {
        match deg {
            0 => Some(Self::Deg0),
            90 => Some(Self::Deg90),
            180 => Some(Self::Deg180),
            270 => Some(Self::Deg270),
            _ => None,
        }
    }
}

impl Serialize for Rotation90 {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u16(self.degrees())
    }
}

impl<'de> Deserialize<'de> for Rotation90 {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let deg = u16::deserialize(deserializer)?;
        Self::from_degrees(deg).ok_or_else(|| {
            serde::de::Error::custom(format!(
                "invalid rotation90 value {deg}: expected 0, 90, 180, or 270"
            ))
        })
    }
}

/// Normalized 2D point in `[0.0, 1.0]` relative to the EXIF-upright source image.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

impl Point {
    pub const fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }
}

/// Four document corners ordered clockwise from top-left:
/// `[top_left, top_right, bottom_right, bottom_left]`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Quad {
    pub top_left: Point,
    pub top_right: Point,
    pub bottom_right: Point,
    pub bottom_left: Point,
}

impl Quad {
    pub const fn full_frame() -> Self {
        Self {
            top_left: Point::new(0.0, 0.0),
            top_right: Point::new(1.0, 0.0),
            bottom_right: Point::new(1.0, 1.0),
            bottom_left: Point::new(0.0, 1.0),
        }
    }

    pub const fn corners(&self) -> [Point; 4] {
        [
            self.top_left,
            self.top_right,
            self.bottom_right,
            self.bottom_left,
        ]
    }
}

/// Per-source processing settings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSettings {
    #[serde(default = "default_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub kind: SourceKind,
    #[serde(default)]
    pub layout: PageLayout,
    #[serde(default)]
    pub split: Option<SplitLine>,
    #[serde(default)]
    pub finger: bool,
    #[serde(default)]
    pub order: SpreadOrder,
}

impl Default for SourceSettings {
    fn default() -> Self {
        Self {
            format_version: SETTINGS_FORMAT_VERSION,
            kind: SourceKind::Document,
            layout: PageLayout::Single,
            split: None,
            finger: false,
            order: SpreadOrder::LeftFirst,
        }
    }
}

impl SourceSettings {
    fn is_default_processing(&self) -> bool {
        self.kind == SourceKind::Document
            && self.layout == PageLayout::Single
            && self.split.is_none()
            && !self.finger
    }
}

/// Per-page processing settings layered on top of an immutable source image.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSettings {
    #[serde(default = "default_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub part: PagePart,
    #[serde(default)]
    pub quad: Option<Quad>,
    #[serde(default)]
    pub fine_rotation: f64,
    #[serde(default)]
    pub rotation90: Rotation90,
    #[serde(default)]
    pub look: Look,
}

impl Default for PageSettings {
    fn default() -> Self {
        Self {
            format_version: SETTINGS_FORMAT_VERSION,
            part: PagePart::Whole,
            quad: None,
            fine_rotation: 0.0,
            rotation90: Rotation90::Deg0,
            look: Look::Original,
        }
    }
}

impl PageSettings {
    fn is_default_processing(&self) -> bool {
        self.part == PagePart::Whole
            && self.quad.is_none()
            && key::quantize_millidegrees(self.fine_rotation) == 0
            && self.rotation90 == Rotation90::Deg0
            && self.look == Look::Original
    }
}

/// Diagnostic flags returned alongside rendered image bytes.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderDiagnostics {
    pub dewarp_failed: bool,
    pub split_failed: bool,
    pub finger_over_text: bool,
    pub possible_duplicate: bool,
    pub passthrough: bool,
    pub width: u32,
    pub height: u32,
}

/// Output of [`render`] and [`thumbnail`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderOutput {
    pub bytes: Vec<u8>,
    pub diagnostics: RenderDiagnostics,
}

/// Result of [`detect_document`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentDetection {
    pub quad: Quad,
    pub confidence: f64,
    pub found: bool,
}

/// Layout hint supplied to real-time viewfinder detection.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LiveLayoutHint {
    Single,
    Spread,
    #[default]
    Auto,
}

/// Short capture guidance hint produced alongside real-time page detection.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LiveGuidance {
    Ready,
    #[default]
    NoPage,
    MoveFarther,
    MoveCloser,
    HoldSteady,
}

/// Compact per-frame state carried between consecutive [`detect_live_preview`] calls
/// to measure temporal stability and page-turn scene change.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveFrameState {
    pub grid_size: u32,
    pub luma_grid: Vec<u8>,
    pub pages: Vec<Quad>,
}

/// Result of [`detect_live_preview`] and [`detect_live_preview_rgb`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveDetection {
    pub pages: Vec<Quad>,
    pub spine: Option<SplitLine>,
    pub detected_layout: PageLayout,
    pub confidence: f64,
    pub stability: f64,
    pub scene_change: f64,
    pub guidance: LiveGuidance,
    pub frame_state: LiveFrameState,
}

/// Result of [`detect_spine`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpineDetection {
    pub split: Option<SplitLine>,
    pub confidence: f64,
    pub found: bool,
}

/// Result of [`classify_page_layout`] and [`classify_page_layout_rgb`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutClassification {
    pub layout: PageLayout,
    pub confidence: f64,
    pub spine: Option<SplitLine>,
}

/// Compact illumination-invariant descriptor of a page for duplicate comparison.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageFingerprint {
    pub grid_size: u32,
    pub contrast_grid: Vec<i8>,
}

/// Result of [`compare_page_fingerprints`] and [`check_possible_duplicate`].
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateCheck {
    pub is_possible_duplicate: bool,
    pub similarity: f64,
}

/// Phase of the page-turn auto-capture state machine (spec §5.3).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PageTurnPhase {
    #[default]
    AwaitingFirstStable,
    WaitingForTurn,
    TurnDetected,
}

/// Serializable state carried between frames for page-turn auto-capture.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageTurnState {
    #[serde(default)]
    pub phase: PageTurnPhase,
    #[serde(default)]
    pub stable_frames: u32,
    #[serde(default)]
    pub turn_motion_started_ms: Option<u64>,
    #[serde(default)]
    pub turn_motion_frames: u32,
    #[serde(default)]
    pub cooldown_until_ms: u64,
}

/// Per-frame preview metrics fed into [`evaluate_page_turn`].
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageTurnFrameInput {
    pub has_page: bool,
    pub guidance: LiveGuidance,
    pub stability: f64,
    pub scene_change: f64,
    pub now_ms: u64,
    #[serde(default)]
    pub has_previous_capture: bool,
}

/// Action recommended by [`evaluate_page_turn`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PageTurnAction {
    None,
    CheckDuplicateThenCapture,
    Capture,
}

/// Result returned by [`evaluate_page_turn`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageTurnDecision {
    pub action: PageTurnAction,
    pub next_state: PageTurnState,
}

/// Result returned by [`confirm_page_turn_capture`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageTurnConfirmResult {
    pub should_capture: bool,
    pub is_duplicate: bool,
    pub similarity: f64,
    pub next_state: PageTurnState,
}

/// Errors returned by scan engine operations.
#[derive(Debug, Error)]
pub enum ScanError {
    #[error("unsupported image format: {0}")]
    UnsupportedFormat(String),
    #[error("damaged or unreadable image: {0}")]
    DamagedImage(String),
    #[error("image dimensions exceed processing limit: {width}x{height}")]
    TooLarge { width: u32, height: u32 },
    #[error("unsupported settings format version: {0}")]
    UnsupportedFormatVersion(u32),
    #[error("invalid setting: {0}")]
    InvalidSetting(String),
    #[error("could not detect book spine to split spread")]
    SplitFailed,
    #[error("failed to encode output JPEG: {0}")]
    EncodeFailed(String),
}

/// Validates a normalized four-corner crop quadrilateral (finite, inside `[0, 1]`,
/// non-degenerate area, and strictly convex with no bow-tie self-intersection).
pub fn validate_quad(quad: &Quad) -> Result<(), ScanError> {
    geometry::validate_quad(quad)
}

/// Validates source-level processing settings.
pub fn validate_source_settings(source: &SourceSettings) -> Result<(), ScanError> {
    if source.format_version != SETTINGS_FORMAT_VERSION {
        return Err(ScanError::UnsupportedFormatVersion(source.format_version));
    }
    if let Some(split) = source.split
        && (!split.top_x.is_finite()
            || !split.bottom_x.is_finite()
            || split.top_x <= 0.0
            || split.top_x >= 1.0
            || split.bottom_x <= 0.0
            || split.bottom_x >= 1.0)
    {
        return Err(ScanError::InvalidSetting(
            "split line x coordinates must be strictly within (0.0, 1.0)".to_string(),
        ));
    }
    Ok(())
}

/// Validates page-level processing settings.
pub fn validate_page_settings(page: &PageSettings) -> Result<(), ScanError> {
    if page.format_version != SETTINGS_FORMAT_VERSION {
        return Err(ScanError::UnsupportedFormatVersion(page.format_version));
    }
    if !page.fine_rotation.is_finite()
        || page.fine_rotation < -MAX_FINE_ROTATION_DEG
        || page.fine_rotation > MAX_FINE_ROTATION_DEG
    {
        return Err(ScanError::InvalidSetting(format!(
            "fineRotation must be within [-{MAX_FINE_ROTATION_DEG}, {MAX_FINE_ROTATION_DEG}], got {}",
            page.fine_rotation
        )));
    }
    if let Some(quad) = &page.quad {
        geometry::validate_quad(quad)?;
    }
    Ok(())
}

/// Validates both source and page settings together.
pub fn validate_settings(source: &SourceSettings, page: &PageSettings) -> Result<(), ScanError> {
    validate_source_settings(source)?;
    validate_page_settings(page)?;
    Ok(())
}

/// Inspects an encoded JPEG or PNG header and returns EXIF-upright `(width, height)`
/// without decoding pixel data or copying the input buffer.
pub fn inspect_dimensions(image_bytes: &[u8]) -> Result<(u32, u32), ScanError> {
    let header = codec::inspect_header(image_bytes)?;
    Ok(header.upright_dimensions())
}

/// Decodes an EXIF-upright JPEG or PNG and encodes it as baseline JPEG at `jpeg_quality`.
pub fn encode_upright_jpeg(image_bytes: &[u8], jpeg_quality: u8) -> Result<Vec<u8>, ScanError> {
    let rgb = codec::decode_upright_rgb(image_bytes)?;
    codec::encode_jpeg_rgb(&rgb, jpeg_quality)
}

fn process_rgb(
    mut rgb: RgbBitmap,
    source: &SourceSettings,
    page: &PageSettings,
    post_extract_max_long_side: Option<u32>,
) -> Result<(ProcessedPixels, RenderDiagnostics), ScanError> {
    let mut diagnostics = RenderDiagnostics::default();

    // 1. Spread splitting and/or perspective rectification.
    if source.layout == PageLayout::Spread && page.part != PagePart::Whole {
        let effective_split = match source.split {
            Some(line) => Some(line),
            None => {
                let det = spine::detect_spine_from_rgb(&rgb);
                if det.found {
                    det.split
                } else {
                    diagnostics.split_failed = true;
                    None
                }
            }
        };

        if let Some(split_line) = effective_split {
            rgb = spine::extract_spread_half(&rgb, page.quad.as_ref(), split_line, page.part)?;
        } else {
            // Spec section 7: when splitting fails, leave as a single page rather than
            // emitting the same full image twice for both spread halves.
            let secondary_part = match source.order {
                SpreadOrder::LeftFirst => PagePart::Right,
                SpreadOrder::RightFirst => PagePart::Left,
            };
            if page.part == secondary_part {
                return Err(ScanError::SplitFailed);
            }
            if let Some(quad) = &page.quad {
                rgb = geometry::warp_perspective(&rgb, quad)?;
            }
        }
    } else if let Some(quad) = &page.quad {
        rgb = geometry::warp_perspective(&rgb, quad)?;
    }

    if let Some(limit) = post_extract_max_long_side {
        rgb = rgb.downscale_to_max_long_side(limit);
    }

    // 2. Book-specific processing: finger removal before dewarping so fingers
    //    do not pollute curved text-line tracing.
    if source.kind == SourceKind::Book {
        if source.finger {
            let (cleaned, over_text) = finger::remove_fingers(&rgb);
            rgb = cleaned;
            diagnostics.finger_over_text = over_text;
        }

        let (dewarped, dewarp_failed) = dewarp::dewarp_book_page(&rgb);
        rgb = dewarped;
        diagnostics.dewarp_failed = dewarp_failed;
    }

    // 3. Fine and 90-degree rotations.
    let mdeg = key::quantize_millidegrees(page.fine_rotation);
    if mdeg != 0 {
        rgb = geometry::rotate_fine(&rgb, mdeg);
    }

    if page.rotation90 != Rotation90::Deg0 {
        rgb = rgb.rotate90(page.rotation90);
    }

    // 4. Visual look filter (Clear runs after dewarping/finger removal to flatten spine shading).
    let processed = match page.look {
        Look::Original => ProcessedPixels::Rgb(rgb),
        Look::Clear => ProcessedPixels::Rgb(looks::apply_clear(&rgb)),
        Look::Gray => ProcessedPixels::Luma(looks::apply_gray(&rgb)),
        Look::Bw => ProcessedPixels::Luma(looks::apply_bw(&rgb)),
    };
    Ok((processed, diagnostics))
}

fn process_pixels(
    source_bytes: &[u8],
    source: &SourceSettings,
    page: &PageSettings,
) -> Result<(ProcessedPixels, RenderDiagnostics), ScanError> {
    let rgb = codec::decode_upright_rgb(source_bytes)?;
    process_rgb(rgb, source, page, None)
}

fn quad_min_span(quad: &Quad) -> f64 {
    let c = quad.corners();
    let min_x = c.iter().map(|p| p.x).fold(1.0f64, f64::min);
    let max_x = c.iter().map(|p| p.x).fold(0.0f64, f64::max);
    let min_y = c.iter().map(|p| p.y).fold(1.0f64, f64::min);
    let max_y = c.iter().map(|p| p.y).fold(0.0f64, f64::max);
    (max_x - min_x).min(max_y - min_y).clamp(0.15, 1.0)
}

fn encode_processed(processed: &ProcessedPixels, jpeg_quality: u8) -> Result<Vec<u8>, ScanError> {
    match processed {
        ProcessedPixels::Rgb(rgb) => codec::encode_jpeg_rgb(rgb, jpeg_quality),
        ProcessedPixels::Luma(luma) => codec::encode_jpeg_luma(luma, jpeg_quality),
    }
}

fn bitmap_from_raw_rgb(rgb: &[u8], width: u32, height: u32) -> Result<RgbBitmap, ScanError> {
    if width == 0 || height == 0 {
        return Err(ScanError::InvalidSetting(
            "raw RGB image dimensions must be >= 1".to_string(),
        ));
    }
    if width > 20_000 || height > 20_000 || u64::from(width) * u64::from(height) > 100_000_000 {
        return Err(ScanError::TooLarge { width, height });
    }
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(3))
        .ok_or(ScanError::TooLarge { width, height })?;
    if rgb.len() != expected {
        return Err(ScanError::InvalidSetting(format!(
            "raw RGB buffer length {} does not match {}x{}x3 ({expected})",
            rgb.len(),
            width,
            height
        )));
    }
    Ok(RgbBitmap {
        width,
        height,
        data: rgb.to_vec(),
    })
}

/// Renders a page from `source_bytes` according to `source`, `page`, and `quality`.
///
/// When all settings are at their initial defaults and `quality == Quality::Original`,
/// returns `source_bytes` verbatim (with `diagnostics.passthrough == true`) after
/// validating the image header.
pub fn render(
    source_bytes: &[u8],
    source: &SourceSettings,
    page: &PageSettings,
    quality: Quality,
) -> Result<RenderOutput, ScanError> {
    validate_settings(source, page)?;

    if source.is_default_processing()
        && page.is_default_processing()
        && quality == Quality::Original
    {
        let header = codec::inspect_header(source_bytes)?;
        let (width, height) = header.upright_dimensions();
        return Ok(RenderOutput {
            bytes: source_bytes.to_vec(),
            diagnostics: RenderDiagnostics {
                passthrough: true,
                width,
                height,
                ..RenderDiagnostics::default()
            },
        });
    }

    let (mut processed, mut diagnostics) = process_pixels(source_bytes, source, page)?;
    let jpeg_quality = match quality {
        Quality::Original => ORIGINAL_REENCODE_JPEG_QUALITY,
        Quality::Balanced => {
            processed = processed.downscale_to_max_long_side(BALANCED_MAX_LONG_SIDE);
            BALANCED_JPEG_QUALITY
        }
        Quality::Compact => {
            processed = processed.downscale_to_max_long_side(COMPACT_MAX_LONG_SIDE);
            COMPACT_JPEG_QUALITY
        }
    };

    let (width, height) = processed.dimensions();
    let bytes = encode_processed(&processed, jpeg_quality)?;
    diagnostics.passthrough = false;
    diagnostics.width = width;
    diagnostics.height = height;
    Ok(RenderOutput { bytes, diagnostics })
}

/// Renders an upright JPEG thumbnail bounded by `max_long_side` without upscaling.
///
/// Downscales the decoded source before heavy filtering and book resampling while
/// keeping at least the diagnostic working resolution (`DEWARP_WORK_MAX_LONG_SIDE`
/// for book pages) so failure diagnostics match [`render`].
pub fn thumbnail(
    source_bytes: &[u8],
    source: &SourceSettings,
    page: &PageSettings,
    max_long_side: u32,
) -> Result<RenderOutput, ScanError> {
    validate_settings(source, page)?;
    if max_long_side == 0 {
        return Err(ScanError::InvalidSetting(
            "thumbnail max_long_side must be >= 1".to_string(),
        ));
    }

    let rgb = codec::decode_upright_rgb(source_bytes)?;
    let page_work_limit = if source.kind == SourceKind::Book {
        max_long_side.max(tuning::DEWARP_WORK_MAX_LONG_SIDE)
    } else {
        max_long_side.max(320)
    };
    let mut pre_extract_limit = if source.layout == PageLayout::Spread && page.part != PagePart::Whole
    {
        page_work_limit.saturating_mul(2)
    } else {
        page_work_limit
    };
    if let Some(quad) = &page.quad {
        let span = quad_min_span(quad);
        let boosted = ((f64::from(pre_extract_limit) / span).ceil() as u32).max(pre_extract_limit);
        pre_extract_limit = boosted;
    }
    let work_rgb = rgb.downscale_to_max_long_side(pre_extract_limit);

    let (processed_work, mut diagnostics) =
        process_rgb(work_rgb, source, page, Some(page_work_limit))?;
    let processed = processed_work.downscale_to_max_long_side(max_long_side);
    let (width, height) = processed.dimensions();
    let bytes = encode_processed(&processed, THUMBNAIL_JPEG_QUALITY)?;
    diagnostics.passthrough = false;
    diagnostics.width = width;
    diagnostics.height = height;
    Ok(RenderOutput { bytes, diagnostics })
}

/// Detects the primary document quadrilateral in an image using classical vision.
pub fn detect_document(image_bytes: &[u8]) -> Result<DocumentDetection, ScanError> {
    let rgb = codec::decode_upright_rgb(image_bytes)?;
    Ok(detect::detect_document_from_rgb(&rgb))
}

/// Detects page boundaries (1 or 2 quads), book spine line, temporal stability,
/// scene change, and capture guidance on a preview-sized encoded image.
pub fn detect_live_preview(
    image_bytes: &[u8],
    layout_hint: LiveLayoutHint,
    prev_frame: Option<&LiveFrameState>,
) -> Result<LiveDetection, ScanError> {
    let rgb = codec::decode_upright_rgb(image_bytes)?;
    Ok(live::detect_live_from_rgb(&rgb, layout_hint, prev_frame))
}

/// Detects page boundaries, spine, stability, and guidance directly on a packed
/// 8-bit RGB preview buffer (zero JPEG/PNG decode overhead for camera pipelines).
pub fn detect_live_preview_rgb(
    rgb: &[u8],
    width: u32,
    height: u32,
    layout_hint: LiveLayoutHint,
    prev_frame: Option<&LiveFrameState>,
) -> Result<LiveDetection, ScanError> {
    let bitmap = bitmap_from_raw_rgb(rgb, width, height)?;
    Ok(live::detect_live_from_rgb(&bitmap, layout_hint, prev_frame))
}

/// Detects the book spine line separating left and right pages in an open spread.
pub fn detect_spine(image_bytes: &[u8]) -> Result<SpineDetection, ScanError> {
    let rgb = codec::decode_upright_rgb(image_bytes)?;
    Ok(spine::detect_spine_from_rgb(&rgb))
}

/// Automatically classifies a captured image as a single page or two-page spread.
pub fn classify_page_layout(image_bytes: &[u8]) -> Result<LayoutClassification, ScanError> {
    let rgb = codec::decode_upright_rgb(image_bytes)?;
    Ok(spine::classify_layout_from_rgb(&rgb))
}

/// Automatically classifies a packed 8-bit RGB frame as single page or spread.
pub fn classify_page_layout_rgb(
    rgb: &[u8],
    width: u32,
    height: u32,
) -> Result<LayoutClassification, ScanError> {
    let bitmap = bitmap_from_raw_rgb(rgb, width, height)?;
    Ok(spine::classify_layout_from_rgb(&bitmap))
}

/// Computes a compact illumination-invariant page fingerprint for duplicate detection.
pub fn page_fingerprint(image_bytes: &[u8]) -> Result<PageFingerprint, ScanError> {
    let rgb = codec::decode_upright_rgb(image_bytes)?;
    Ok(duplicate::compute_fingerprint_from_rgb(&rgb))
}

/// Computes a compact page fingerprint directly from a packed 8-bit RGB buffer.
pub fn page_fingerprint_rgb(
    rgb: &[u8],
    width: u32,
    height: u32,
) -> Result<PageFingerprint, ScanError> {
    let bitmap = bitmap_from_raw_rgb(rgb, width, height)?;
    Ok(duplicate::compute_fingerprint_from_rgb(&bitmap))
}

/// Compares two [`PageFingerprint`] values to determine if they may be duplicate shots.
pub fn compare_page_fingerprints(a: &PageFingerprint, b: &PageFingerprint) -> DuplicateCheck {
    duplicate::compare_fingerprints(a, b)
}

/// Compares two encoded source images to determine if they may be duplicate shots
/// of the same page (tolerant to slight hand shake and exposure changes).
pub fn check_possible_duplicate(
    image_a: &[u8],
    image_b: &[u8],
) -> Result<DuplicateCheck, ScanError> {
    let fp_a = page_fingerprint(image_a)?;
    let fp_b = page_fingerprint(image_b)?;
    Ok(duplicate::compare_fingerprints(&fp_a, &fp_b))
}

/// Returns the post-capture [`PageTurnState`] (`WaitingForTurn` with cooldown).
pub fn page_turn_after_capture(now_ms: u64) -> PageTurnState {
    page_turn::state_after_capture(now_ms)
}

/// Advances the page-turn auto-capture state machine by one live preview frame.
pub fn evaluate_page_turn(
    state: &PageTurnState,
    input: &PageTurnFrameInput,
) -> PageTurnDecision {
    page_turn::evaluate(state, input)
}

/// Confirms whether a candidate auto-capture should proceed by comparing the
/// current preview fingerprint against the last captured page fingerprint.
pub fn confirm_page_turn_capture(
    state: &PageTurnState,
    last_captured: &PageFingerprint,
    current_preview: &PageFingerprint,
    now_ms: u64,
) -> PageTurnConfirmResult {
    page_turn::confirm_capture(state, last_captured, current_preview, now_ms)
}

/// Returns the canonical 64-character lowercase hex SHA-256 cache key for OCR
/// results tied to `(source_sha256, source, page)`.
pub fn cache_key(source_sha256: &str, source: &SourceSettings, page: &PageSettings) -> String {
    key::compute_cache_key(source_sha256, source, page)
}

/// Returns the canonical 64-character lowercase hex SHA-256 cache key for rendered
/// JPEG output tied to `(source_sha256, source, page, quality)`.
pub fn render_cache_key(
    source_sha256: &str,
    source: &SourceSettings,
    page: &PageSettings,
    quality: Quality,
) -> String {
    key::compute_render_cache_key(source_sha256, source, page, quality)
}
