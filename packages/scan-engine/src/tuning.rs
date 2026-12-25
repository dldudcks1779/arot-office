//! Centralized tunable parameters for Phase 2 book scanning algorithms.
//!
//! All constants in this module are tunable parameters (spec §14) grouped in one
//! place so they can be calibrated against real book captures outside the repo
//! without chasing magic numbers across modules.

// ---------------------------------------------------------------------------
// Real-time preview detection (spec §5.3, §7, §14)
// ---------------------------------------------------------------------------

/// Tunable parameter (spec §14): recommended preview input long side (px).
pub const LIVE_PREVIEW_MAX_LONG_SIDE: u32 = 640;

/// Tunable parameter (spec §14): internal working long side (px) for live
/// boundary and spine detection so per-frame analysis stays fast.
pub const LIVE_WORK_MAX_LONG_SIDE: u32 = 192;

/// Tunable parameter (spec §14): compact thumbnail grid dimension used for
/// frame-to-frame stability and page-turn scene change estimation.
pub const LIVE_STATE_GRID_SIZE: u32 = 16;

/// Tunable parameter (spec §14): normalized corner movement at which stability
/// drops to 0.0.
pub const LIVE_STABILITY_MAX_MOTION_MILLI: u32 = 60; // 0.060 of frame

/// Tunable parameter (spec §14): normalized luma scene-change delta at which
/// stability drops to 0.0.
pub const LIVE_STABILITY_MAX_SCENE_MILLI: u32 = 180; // 0.180

/// Tunable parameter (spec §14): minimum stability required for `LiveGuidance::Ready`.
pub const LIVE_READY_STABILITY_THRESHOLD: f64 = 0.75;

/// Tunable parameter (spec §14): maximum page area ratio (%) before suggesting
/// "move farther".
pub const LIVE_TOO_CLOSE_AREA_PCT: u32 = 95;

/// Tunable parameter (spec §14): minimum page area ratio (%) before suggesting
/// "move closer".
pub const LIVE_TOO_FAR_AREA_PCT: u32 = 15;

// ---------------------------------------------------------------------------
// Spine detection and single/spread classification (spec §7, §14)
// ---------------------------------------------------------------------------

/// Tunable parameter (spec §14): working long side (px) for spine analysis.
pub const SPINE_WORK_MAX_LONG_SIDE: u32 = 320;

/// Tunable parameter (spec §14): central horizontal search window for spine
/// midpoint as thousandths of book width (`0.32..=0.68`).
pub const SPINE_SEARCH_MIN_MILLI: usize = 320;
pub const SPINE_SEARCH_MAX_MILLI: usize = 680;

/// Tunable parameter (spec §14): maximum allowed horizontal shift between top
/// and bottom spine endpoints as thousandths of book width (`±0.10`).
pub const SPINE_MAX_TILT_MILLI: usize = 100;

/// Tunable parameter (spec §14): number of vertical bands used to measure
/// top-to-bottom consistency of the spine gutter valley.
pub const SPINE_VERTICAL_BANDS: usize = 16;

/// Tunable parameter (spec §14): minimum local high-pass contrast to treat a
/// pixel as sharp ink rather than smooth spine shading.
pub const SPINE_INK_CONTRAST: i32 = 24;

/// Tunable parameter (spec §14): minimum confidence (`0..=1000` milli) to report
/// a valid book spine.
pub const SPINE_MIN_CONFIDENCE_MILLI: u32 = 420;

/// Tunable parameter (spec §14): minimum book aspect ratio (`width * 1000 / height`)
/// that positively favors a two-page spread over a single portrait page.
pub const SPREAD_MIN_ASPECT_MILLI: u32 = 1050;

/// Tunable parameter (spec §14): combined spread score threshold (`0..=1000`)
/// for automatic `PageLayout::Spread` classification.
pub const LAYOUT_SPREAD_THRESHOLD_MILLI: u32 = 500;

// ---------------------------------------------------------------------------
// Curved page dewarping (spec §7, §14)
// ---------------------------------------------------------------------------

/// Tunable parameter (spec §14): working long side (px) for text-line tracing.
pub const DEWARP_WORK_MAX_LONG_SIDE: u32 = 640;

/// Tunable parameter (spec §14): number of vertical strips used to sample curved
/// text-line centroids across the page width.
pub const DEWARP_NUM_STRIPS: usize = 32;

/// Tunable parameter (spec §14): maximum consecutive empty strips allowed when
/// chaining a text line across word spaces.
pub const DEWARP_MAX_GAP_STRIPS: usize = 5;

/// Tunable parameter (spec §14): minimum number of strip samples for a valid
/// tracked text line.
pub const DEWARP_MIN_LINE_SAMPLES: usize = 6;

/// Tunable parameter (spec §14): minimum horizontal span of a tracked text line
/// as thousandths of working page width (`0.30`).
pub const DEWARP_MIN_LINE_SPAN_MILLI: usize = 300;

/// Tunable parameter (spec §14): minimum number of valid text lines required to
/// fit a page surface model (below this, dewarp fails gracefully).
pub const DEWARP_MIN_TEXT_LINES: usize = 3;

/// Tunable parameter (spec §14): maximum curvature below which the page is
/// treated as already flat (in working pixels, skipped to avoid resampling blur).
pub const DEWARP_FLAT_EPSILON_PX: f64 = 0.75;

/// Tunable parameter (spec §14): maximum allowed vertical displacement as a
/// fraction of page height before rejecting an unstable surface fit.
pub const DEWARP_MAX_DISPLACEMENT_RATIO: f64 = 0.18;

/// Tunable parameter (spec §14): target straightness RMS residual (px) used by
/// synthetic verification tests after dewarping a curved book page.
pub const DEWARP_STRAIGHTNESS_TARGET_PX: f64 = 2.0;

// ---------------------------------------------------------------------------
// Finger detection and removal (spec §6.4, §7, §14)
// ---------------------------------------------------------------------------

/// Tunable parameter (spec §14): working long side (px) for skin mask analysis.
pub const FINGER_WORK_MAX_LONG_SIDE: u32 = 320;

/// Tunable parameter (spec §14): YCbCr skin-tone cluster bounds (Chai & Ngan 1999).
pub const FINGER_SKIN_Y_MIN: u8 = 45;
pub const FINGER_SKIN_Y_MAX: u8 = 240;
pub const FINGER_SKIN_CB_MIN: u8 = 77;
pub const FINGER_SKIN_CB_MAX: u8 = 127;
pub const FINGER_SKIN_CR_MIN: u8 = 133;
pub const FINGER_SKIN_CR_MAX: u8 = 173;

/// Tunable parameter (spec §14): minimum RGB warm-channel separation to reject
/// neutral cream paper and gray shadows.
pub const FINGER_SKIN_MIN_R_MINUS_B: i32 = 16;
pub const FINGER_SKIN_MIN_R_MINUS_G: i32 = 8;

/// Tunable parameter (spec §14): distance from any page edge (thousandths of
/// width/height) within which a skin blob qualifies as an edge-holding finger.
pub const FINGER_EDGE_BAND_MILLI: usize = 50; // 5%

/// Tunable parameter (spec §14): allowed finger area bounds in basis points
/// (`1 / 10_000` of page area): `[0.15%, 18%]`.
pub const FINGER_MIN_AREA_BPS: usize = 15;
pub const FINGER_MAX_AREA_BPS: usize = 1800;

/// Tunable parameter (spec §14): minimum luminance drop below local paper to
/// classify a halo pixel near a finger as dark text ink.
pub const FINGER_HALO_INK_DROP: i32 = 55;

/// Tunable parameter (spec §14): minimum ink-pixel contact count along a finger
/// boundary halo to flag `finger_over_text = true`.
pub const FINGER_OVER_TEXT_MIN_INK_PIXELS: usize = 10;

/// Tunable parameter (spec §14): minimum fraction (milli) of finger perimeter
/// touching dark text ink to flag `finger_over_text = true`.
pub const FINGER_OVER_TEXT_MIN_HALO_MILLI: usize = 45; // 4.5% of inner perimeter

// ---------------------------------------------------------------------------
// Duplicate page detection (spec §5.3, §7, §14)
// ---------------------------------------------------------------------------

/// Tunable parameter (spec §14): grid size for compact illumination-invariant
/// page fingerprints (`32 x 32`).
pub const DUPLICATE_GRID_SIZE: u32 = 32;

/// Tunable parameter (spec §14): maximum integer shift (±cells on the fingerprint
/// grid) tested to absorb slight camera hand shake between captures.
pub const DUPLICATE_MAX_SHIFT: i32 = 2;

/// Tunable parameter (spec §14): similarity threshold (`0..=1000` milli) at or
/// above which two consecutive pages are flagged as possible duplicates.
pub const DUPLICATE_SIMILARITY_THRESHOLD_MILLI: u32 = 720; // 0.720

// ---------------------------------------------------------------------------
// Page-turn auto-capture state machine (spec §5.3, §14)
// ---------------------------------------------------------------------------

/// Tunable parameter (spec §14): consecutive steady preview frames required
/// before firing an automatic page-turn capture.
pub const PAGE_TURN_REQUIRED_STABLE_FRAMES: u32 = 3;

/// Tunable parameter (spec §14): minimum frame stability (`0.0..=1.0`) to count
/// a preview frame as steady for page-turn auto-capture.
pub const PAGE_TURN_MIN_STABILITY: f64 = 0.78;

/// Tunable parameter (spec §14): minimum frame-to-frame scene change
/// (`0.0..=1.0`) treated as active page-turn motion rather than minor exposure,
/// focus, or sensor noise variation.
pub const PAGE_TURN_SCENE_CHANGE_THRESHOLD: f64 = 0.22;

/// Tunable parameter (spec §14): minimum continuous duration (ms) that large
/// scene change or page occlusion must persist before confirming a page turn.
pub const PAGE_TURN_MIN_MOTION_MS: u64 = 300;

/// Tunable parameter (spec §14): minimum consecutive motion frames required
/// alongside `PAGE_TURN_MIN_MOTION_MS` to confirm a page turn.
pub const PAGE_TURN_MIN_MOTION_FRAMES: u32 = 3;

/// Tunable parameter (spec §14): cooldown duration (ms) after a capture settles
/// before watching for the next page turn.
pub const PAGE_TURN_CAPTURE_COOLDOWN_MS: u64 = 1500;
