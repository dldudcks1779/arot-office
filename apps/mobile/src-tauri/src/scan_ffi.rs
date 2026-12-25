//! Native FFI bridge exposing `scan-engine` directly to Android (JNI) and iOS (C ABI)
//! book camera UIs so both platforms execute the exact same on-device Rust engine.
//!
//! # Memory ownership contract
//! - **C ABI (`ieum_scan_*`)**:
//!   - All input pointers (`*const u8` paired with `usize` lengths) are borrowed by Rust
//!     only for the duration of the call. Rust never retains, mutates, or frees caller memory.
//!   - Every function returning [`IeumScanBuffer`] transfers ownership of a Rust-allocated
//!     UTF-8 JSON payload (`{"ok":true,"data":...}` or `{"ok":false,"error":"..."}`) to the
//!     caller. The caller MUST free every non-null buffer exactly once with
//!     [`ieum_scan_free_buffer`].
//! - **Android JNI (`Java_com_ieumoffice_mobile_plugin_ScanEngineNative_*`)**:
//!   - Input `jbyteArray` and `jstring` handles are borrowed for the duration of the call
//!     and remain owned by ART.
//!   - Returned `jstring` payloads are newly allocated JVM strings managed by ART's GC.
//!
//! # Panic safety note
//! The mobile app's release profile sets `panic = "abort"` in `Cargo.toml`, so
//! [`std::panic::catch_unwind`] cannot intercept panics in release builds (any panic
//! aborts the process immediately). `catch_unwind` is kept only as a secondary guard
//! for unwind-enabled debug/test builds; preventing crashes across C/Swift and JNI
//! boundaries relies on strict input validation and bounds-checked arithmetic inside
//! this module and `scan-engine`.

use scan_engine::{
    LiveFrameState, LiveLayoutHint, PageFingerprint, PageTurnFrameInput, PageTurnState,
};
use serde::Serialize;
use std::panic::{AssertUnwindSafe, catch_unwind};

/// Layout hint constant for [`LiveLayoutHint::Auto`].
pub const SCAN_LAYOUT_HINT_AUTO: u32 = 0;
/// Layout hint constant for [`LiveLayoutHint::Single`].
pub const SCAN_LAYOUT_HINT_SINGLE: u32 = 1;
/// Layout hint constant for [`LiveLayoutHint::Spread`].
pub const SCAN_LAYOUT_HINT_SPREAD: u32 = 2;

/// Heap-allocated UTF-8 JSON buffer returned across the C ABI.
///
/// # Ownership
/// - Owned by the caller upon return.
/// - `ptr` points to `len` valid UTF-8 bytes (not NUL-terminated), or is null when `len == 0`.
/// - Caller MUST release the buffer exactly once via [`ieum_scan_free_buffer`].
#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct IeumScanBuffer {
    pub ptr: *mut u8,
    pub len: usize,
}

#[derive(Serialize)]
struct OkEnvelope<T: Serialize> {
    ok: bool,
    data: T,
}

#[derive(Serialize)]
struct ErrEnvelope<'a> {
    ok: bool,
    error: &'a str,
}

fn ok_json<T: Serialize>(data: T) -> String {
    serde_json::to_string(&OkEnvelope { ok: true, data })
        .unwrap_or_else(|e| err_json(&format!("failed to serialize scan engine output: {e}")))
}

fn err_json(msg: &str) -> String {
    serde_json::to_string(&ErrEnvelope {
        ok: false,
        error: msg,
    })
    .unwrap_or_else(|_| "{\"ok\":false,\"error\":\"serialization failure\"}".to_string())
}

fn parse_layout_hint(code: u32) -> Result<LiveLayoutHint, String> {
    match code {
        SCAN_LAYOUT_HINT_AUTO => Ok(LiveLayoutHint::Auto),
        SCAN_LAYOUT_HINT_SINGLE => Ok(LiveLayoutHint::Single),
        SCAN_LAYOUT_HINT_SPREAD => Ok(LiveLayoutHint::Spread),
        other => Err(format!(
            "invalid layout_hint {other}: expected 0 (auto), 1 (single), or 2 (spread)"
        )),
    }
}

fn parse_prev_frame_state(prev_json: Option<&str>) -> Result<Option<LiveFrameState>, String> {
    let Some(text) = prev_json else {
        return Ok(None);
    };
    if text.trim().is_empty() {
        return Ok(None);
    }
    let state = serde_json::from_str::<LiveFrameState>(text)
        .map_err(|e| format!("invalid prevStateJson: {e}"))?;
    if state.grid_size > 256 || state.luma_grid.len() > 65_536 || state.pages.len() > 16 {
        return Err("prevStateJson exceeds allowed bounds".to_string());
    }
    Ok(Some(state))
}

fn alloc_buffer_from_string(json: String) -> IeumScanBuffer {
    let bytes = json.into_bytes();
    if bytes.is_empty() {
        return IeumScanBuffer {
            ptr: std::ptr::null_mut(),
            len: 0,
        };
    }
    let boxed: Box<[u8]> = bytes.into_boxed_slice();
    let len = boxed.len();
    let ptr = Box::into_raw(boxed) as *mut u8;
    IeumScanBuffer { ptr, len }
}

unsafe fn borrow_required_slice<'a>(ptr: *const u8, len: usize, name: &str) -> Result<&'a [u8], String> {
    if ptr.is_null() {
        return Err(format!("{name} pointer is null"));
    }
    if len == 0 {
        return Err(format!("{name} buffer is empty"));
    }
    // SAFETY: Caller guarantees `ptr` is valid for `len` bytes for the duration of the FFI call.
    Ok(unsafe { std::slice::from_raw_parts(ptr, len) })
}

unsafe fn borrow_optional_utf8<'a>(
    ptr: *const u8,
    len: usize,
    name: &str,
) -> Result<Option<&'a str>, String> {
    if ptr.is_null() || len == 0 {
        return Ok(None);
    }
    // SAFETY: Caller guarantees `ptr` is valid for `len` bytes for the duration of the FFI call.
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    std::str::from_utf8(bytes)
        .map(Some)
        .map_err(|e| format!("{name} is not valid UTF-8: {e}"))
}

fn run_json_ffi(op: impl FnOnce() -> Result<String, String>) -> String {
    match catch_unwind(AssertUnwindSafe(op)) {
        Ok(Ok(json)) => json,
        Ok(Err(msg)) => err_json(&msg),
        Err(_) => err_json("internal panic in scan-engine FFI"),
    }
}

fn dispatch_detect_live_preview_rgb(
    rgb: &[u8],
    width: u32,
    height: u32,
    layout_hint: u32,
    prev_state_json: Option<&str>,
) -> Result<String, String> {
    let hint = parse_layout_hint(layout_hint)?;
    let prev = parse_prev_frame_state(prev_state_json)?;
    let det = scan_engine::detect_live_preview_rgb(rgb, width, height, hint, prev.as_ref())
        .map_err(|e| e.to_string())?;
    Ok(ok_json(det))
}

fn dispatch_detect_live_preview_encoded(
    image_bytes: &[u8],
    layout_hint: u32,
    prev_state_json: Option<&str>,
) -> Result<String, String> {
    let hint = parse_layout_hint(layout_hint)?;
    let prev = parse_prev_frame_state(prev_state_json)?;
    let det = scan_engine::detect_live_preview(image_bytes, hint, prev.as_ref())
        .map_err(|e| e.to_string())?;
    Ok(ok_json(det))
}

fn dispatch_classify_page_layout_rgb(rgb: &[u8], width: u32, height: u32) -> Result<String, String> {
    let res = scan_engine::classify_page_layout_rgb(rgb, width, height)
        .map_err(|e| e.to_string())?;
    Ok(ok_json(res))
}

fn dispatch_classify_page_layout_encoded(image_bytes: &[u8]) -> Result<String, String> {
    let res = scan_engine::classify_page_layout(image_bytes).map_err(|e| e.to_string())?;
    Ok(ok_json(res))
}

fn dispatch_page_fingerprint_rgb(rgb: &[u8], width: u32, height: u32) -> Result<String, String> {
    let fp = scan_engine::page_fingerprint_rgb(rgb, width, height).map_err(|e| e.to_string())?;
    Ok(ok_json(fp))
}

fn dispatch_page_fingerprint_encoded(image_bytes: &[u8]) -> Result<String, String> {
    let fp = scan_engine::page_fingerprint(image_bytes).map_err(|e| e.to_string())?;
    Ok(ok_json(fp))
}

fn dispatch_compare_page_fingerprints(a_json: &str, b_json: &str) -> Result<String, String> {
    let a: PageFingerprint =
        serde_json::from_str(a_json).map_err(|e| format!("invalid fingerprint a: {e}"))?;
    let b: PageFingerprint =
        serde_json::from_str(b_json).map_err(|e| format!("invalid fingerprint b: {e}"))?;
    let cmp = scan_engine::compare_page_fingerprints(&a, &b);
    Ok(ok_json(cmp))
}

fn dispatch_check_possible_duplicate(image_a: &[u8], image_b: &[u8]) -> Result<String, String> {
    let cmp =
        scan_engine::check_possible_duplicate(image_a, image_b).map_err(|e| e.to_string())?;
    Ok(ok_json(cmp))
}

fn parse_optional_page_turn_state(state_json: Option<&str>) -> Result<PageTurnState, String> {
    let Some(text) = state_json else {
        return Ok(PageTurnState::default());
    };
    if text.trim().is_empty() {
        return Ok(PageTurnState::default());
    }
    serde_json::from_str::<PageTurnState>(text).map_err(|e| format!("invalid pageTurnState: {e}"))
}

fn dispatch_evaluate_page_turn(
    state_json: Option<&str>,
    input_json: &str,
) -> Result<String, String> {
    let state = parse_optional_page_turn_state(state_json)?;
    let input: PageTurnFrameInput =
        serde_json::from_str(input_json).map_err(|e| format!("invalid pageTurnInput: {e}"))?;
    let decision = scan_engine::evaluate_page_turn(&state, &input);
    Ok(ok_json(decision))
}

fn dispatch_confirm_page_turn_capture(
    state_json: Option<&str>,
    last_fp_json: &str,
    current_fp_json: &str,
    now_ms: u64,
) -> Result<String, String> {
    let state = parse_optional_page_turn_state(state_json)?;
    let last_fp: PageFingerprint = serde_json::from_str(last_fp_json)
        .map_err(|e| format!("invalid last fingerprint: {e}"))?;
    let current_fp: PageFingerprint = serde_json::from_str(current_fp_json)
        .map_err(|e| format!("invalid current fingerprint: {e}"))?;
    let result = scan_engine::confirm_page_turn_capture(&state, &last_fp, &current_fp, now_ms);
    Ok(ok_json(result))
}

fn dispatch_page_turn_after_capture(now_ms: u64) -> Result<String, String> {
    let state = scan_engine::page_turn_after_capture(now_ms);
    Ok(ok_json(state))
}

/// Returns the Rust `scan-engine` settings/ABI version (`>= 1`).
///
/// # Ownership
/// Returns a value by copy; no memory is allocated.
#[unsafe(no_mangle)]
pub extern "C" fn ieum_scan_engine_version() -> u32 {
    scan_engine::SETTINGS_FORMAT_VERSION
}

/// Releases a buffer returned by any `ieum_scan_*` C ABI function.
///
/// # Ownership & Safety
/// - `buf` MUST be a value previously returned by an `ieum_scan_*` function and not yet freed.
/// - Passing `ptr == null` or `len == 0` is a safe no-op.
/// - Calling this more than once on the same non-null buffer is undefined behavior.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_free_buffer(buf: IeumScanBuffer) {
    if buf.ptr.is_null() || buf.len == 0 {
        return;
    }
    let slice_ptr = std::ptr::slice_from_raw_parts_mut(buf.ptr, buf.len);
    // SAFETY: `buf.ptr` and `buf.len` originated from `Box::into_raw(Vec::into_boxed_slice())`.
    let _ = unsafe { Box::from_raw(slice_ptr) };
}

/// Detects page boundaries, spine line, temporal stability, scene change, and capture
/// guidance on a packed 8-bit RGB preview buffer (`width * height * 3` bytes).
///
/// # Ownership & Safety
/// - `rgb_ptr` and `prev_state_json_ptr` (optional, may be null when `prev_state_json_len == 0`)
///   are borrowed only for the duration of this call.
/// - Returns a caller-owned [`IeumScanBuffer`] containing UTF-8 JSON; caller MUST release it
///   with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_detect_live_preview_rgb(
    rgb_ptr: *const u8,
    rgb_len: usize,
    width: u32,
    height: u32,
    layout_hint: u32,
    prev_state_json_ptr: *const u8,
    prev_state_json_len: usize,
) -> IeumScanBuffer {
    let json = run_json_ffi(|| {
        let rgb = unsafe { borrow_required_slice(rgb_ptr, rgb_len, "rgb") }?;
        let prev =
            unsafe { borrow_optional_utf8(prev_state_json_ptr, prev_state_json_len, "prev_state") }?;
        dispatch_detect_live_preview_rgb(rgb, width, height, layout_hint, prev)
    });
    alloc_buffer_from_string(json)
}

/// Detects page boundaries, spine line, stability, scene change, and capture guidance on
/// an encoded JPEG/PNG preview image.
///
/// # Ownership & Safety
/// - `image_ptr` and optional `prev_state_json_ptr` are borrowed only during this call.
/// - Returns a caller-owned [`IeumScanBuffer`] that MUST be freed with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_detect_live_preview_encoded(
    image_ptr: *const u8,
    image_len: usize,
    layout_hint: u32,
    prev_state_json_ptr: *const u8,
    prev_state_json_len: usize,
) -> IeumScanBuffer {
    let json = run_json_ffi(|| {
        let image = unsafe { borrow_required_slice(image_ptr, image_len, "image") }?;
        let prev =
            unsafe { borrow_optional_utf8(prev_state_json_ptr, prev_state_json_len, "prev_state") }?;
        dispatch_detect_live_preview_encoded(image, layout_hint, prev)
    });
    alloc_buffer_from_string(json)
}

/// Automatically classifies a packed 8-bit RGB frame as single page or two-page spread.
///
/// # Ownership & Safety
/// - `rgb_ptr` is borrowed only during this call.
/// - Returns a caller-owned [`IeumScanBuffer`] that MUST be freed with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_classify_page_layout_rgb(
    rgb_ptr: *const u8,
    rgb_len: usize,
    width: u32,
    height: u32,
) -> IeumScanBuffer {
    let json = run_json_ffi(|| {
        let rgb = unsafe { borrow_required_slice(rgb_ptr, rgb_len, "rgb") }?;
        dispatch_classify_page_layout_rgb(rgb, width, height)
    });
    alloc_buffer_from_string(json)
}

/// Automatically classifies an encoded JPEG/PNG capture as single page or two-page spread.
///
/// # Ownership & Safety
/// - `image_ptr` is borrowed only during this call.
/// - Returns a caller-owned [`IeumScanBuffer`] that MUST be freed with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_classify_page_layout_encoded(
    image_ptr: *const u8,
    image_len: usize,
) -> IeumScanBuffer {
    let json = run_json_ffi(|| {
        let image = unsafe { borrow_required_slice(image_ptr, image_len, "image") }?;
        dispatch_classify_page_layout_encoded(image)
    });
    alloc_buffer_from_string(json)
}

/// Computes an illumination-invariant page fingerprint from a packed 8-bit RGB buffer.
///
/// # Ownership & Safety
/// - `rgb_ptr` is borrowed only during this call.
/// - Returns a caller-owned [`IeumScanBuffer`] that MUST be freed with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_page_fingerprint_rgb(
    rgb_ptr: *const u8,
    rgb_len: usize,
    width: u32,
    height: u32,
) -> IeumScanBuffer {
    let json = run_json_ffi(|| {
        let rgb = unsafe { borrow_required_slice(rgb_ptr, rgb_len, "rgb") }?;
        dispatch_page_fingerprint_rgb(rgb, width, height)
    });
    alloc_buffer_from_string(json)
}

/// Computes an illumination-invariant page fingerprint from an encoded JPEG/PNG image.
///
/// # Ownership & Safety
/// - `image_ptr` is borrowed only during this call.
/// - Returns a caller-owned [`IeumScanBuffer`] that MUST be freed with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_page_fingerprint_encoded(
    image_ptr: *const u8,
    image_len: usize,
) -> IeumScanBuffer {
    let json = run_json_ffi(|| {
        let image = unsafe { borrow_required_slice(image_ptr, image_len, "image") }?;
        dispatch_page_fingerprint_encoded(image)
    });
    alloc_buffer_from_string(json)
}

/// Compares two serialized `PageFingerprint` JSON buffers for duplicate-page detection.
///
/// # Ownership & Safety
/// - `a_json_ptr` and `b_json_ptr` are borrowed only during this call.
/// - Returns a caller-owned [`IeumScanBuffer`] that MUST be freed with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_compare_page_fingerprints(
    a_json_ptr: *const u8,
    a_json_len: usize,
    b_json_ptr: *const u8,
    b_json_len: usize,
) -> IeumScanBuffer {
    let json = run_json_ffi(|| {
        let a_bytes = unsafe { borrow_required_slice(a_json_ptr, a_json_len, "a_json") }?;
        let b_bytes = unsafe { borrow_required_slice(b_json_ptr, b_json_len, "b_json") }?;
        let a_str =
            std::str::from_utf8(a_bytes).map_err(|e| format!("a_json is not valid UTF-8: {e}"))?;
        let b_str =
            std::str::from_utf8(b_bytes).map_err(|e| format!("b_json is not valid UTF-8: {e}"))?;
        dispatch_compare_page_fingerprints(a_str, b_str)
    });
    alloc_buffer_from_string(json)
}

/// Compares two encoded JPEG/PNG captures directly to check for duplicate pages.
///
/// # Ownership & Safety
/// - `image_a_ptr` and `image_b_ptr` are borrowed only during this call.
/// - Returns a caller-owned [`IeumScanBuffer`] that MUST be freed with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_check_possible_duplicate(
    image_a_ptr: *const u8,
    image_a_len: usize,
    image_b_ptr: *const u8,
    image_b_len: usize,
) -> IeumScanBuffer {
    let json = run_json_ffi(|| {
        let image_a = unsafe { borrow_required_slice(image_a_ptr, image_a_len, "image_a") }?;
        let image_b = unsafe { borrow_required_slice(image_b_ptr, image_b_len, "image_b") }?;
        dispatch_check_possible_duplicate(image_a, image_b)
    });
    alloc_buffer_from_string(json)
}

/// Advances the deterministic page-turn auto-capture state machine by one live preview frame.
///
/// # Ownership & Safety
/// - `state_json_ptr` (optional, may be null when `state_json_len == 0`) and `input_json_ptr`
///   are borrowed only during this call.
/// - Returns a caller-owned [`IeumScanBuffer`] that MUST be freed with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_evaluate_page_turn(
    state_json_ptr: *const u8,
    state_json_len: usize,
    input_json_ptr: *const u8,
    input_json_len: usize,
) -> IeumScanBuffer {
    let json = run_json_ffi(|| {
        let state = unsafe { borrow_optional_utf8(state_json_ptr, state_json_len, "state_json") }?;
        let input_bytes =
            unsafe { borrow_required_slice(input_json_ptr, input_json_len, "input_json") }?;
        let input_str = std::str::from_utf8(input_bytes)
            .map_err(|e| format!("input_json is not valid UTF-8: {e}"))?;
        dispatch_evaluate_page_turn(state, input_str)
    });
    alloc_buffer_from_string(json)
}

/// Confirms a candidate page-turn auto-capture by comparing the current preview fingerprint
/// against the last captured page fingerprint.
///
/// # Ownership & Safety
/// - All input JSON buffers are borrowed only during this call.
/// - Returns a caller-owned [`IeumScanBuffer`] that MUST be freed with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ieum_scan_confirm_page_turn_capture(
    state_json_ptr: *const u8,
    state_json_len: usize,
    last_fp_json_ptr: *const u8,
    last_fp_json_len: usize,
    current_fp_json_ptr: *const u8,
    current_fp_json_len: usize,
    now_ms: u64,
) -> IeumScanBuffer {
    let json = run_json_ffi(|| {
        let state = unsafe { borrow_optional_utf8(state_json_ptr, state_json_len, "state_json") }?;
        let last_bytes =
            unsafe { borrow_required_slice(last_fp_json_ptr, last_fp_json_len, "last_fp_json") }?;
        let current_bytes = unsafe {
            borrow_required_slice(current_fp_json_ptr, current_fp_json_len, "current_fp_json")
        }?;
        let last_str = std::str::from_utf8(last_bytes)
            .map_err(|e| format!("last_fp_json is not valid UTF-8: {e}"))?;
        let current_str = std::str::from_utf8(current_bytes)
            .map_err(|e| format!("current_fp_json is not valid UTF-8: {e}"))?;
        dispatch_confirm_page_turn_capture(state, last_str, current_str, now_ms)
    });
    alloc_buffer_from_string(json)
}

/// Returns the serialized post-capture `PageTurnState` (`waiting-for-turn` with cooldown).
///
/// # Ownership & Safety
/// - Returns a caller-owned [`IeumScanBuffer`] that MUST be freed with [`ieum_scan_free_buffer`].
#[unsafe(no_mangle)]
pub extern "C" fn ieum_scan_page_turn_after_capture(now_ms: u64) -> IeumScanBuffer {
    let json = run_json_ffi(|| dispatch_page_turn_after_capture(now_ms));
    alloc_buffer_from_string(json)
}

#[cfg(target_os = "android")]
mod android_jni {
    use super::*;
    use jni::JNIEnv;
    use jni::objects::{JByteArray, JClass, JString};
    use jni::sys::{jint, jlong, jstring};

    fn to_jstring(env: &mut JNIEnv, json: &str) -> jstring {
        match env.new_string(json) {
            Ok(s) => s.into_raw(),
            Err(_) => std::ptr::null_mut(),
        }
    }

    fn read_byte_array(env: &JNIEnv, arr: &JByteArray, name: &str) -> Result<Vec<u8>, String> {
        if arr.is_null() {
            return Err(format!("{name} byte array is null"));
        }
        let bytes = env
            .convert_byte_array(arr)
            .map_err(|e| format!("failed to read {name} byte array: {e}"))?;
        if bytes.is_empty() {
            return Err(format!("{name} byte array is empty"));
        }
        Ok(bytes)
    }

    fn read_optional_string(
        env: &mut JNIEnv,
        s: &JString,
        name: &str,
    ) -> Result<Option<String>, String> {
        if s.is_null() {
            return Ok(None);
        }
        let text: String = env
            .get_string(s)
            .map_err(|e| format!("failed to read {name} string: {e}"))?
            .into();
        if text.is_empty() {
            Ok(None)
        } else {
            Ok(Some(text))
        }
    }

    fn read_required_string(env: &mut JNIEnv, s: &JString, name: &str) -> Result<String, String> {
        read_optional_string(env, s, name)?
            .ok_or_else(|| format!("{name} string is null or empty"))
    }

    /// JNI entry for `ScanEngineNative.nativeEngineVersion()`.
    /// Returns the Rust `scan-engine` settings/ABI version (`>= 1`).
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativeEngineVersion(
        _env: JNIEnv,
        _class: JClass,
    ) -> jint {
        scan_engine::SETTINGS_FORMAT_VERSION as jint
    }

    /// JNI entry for `ScanEngineNative.nativeDetectLivePreviewRgb(...)`.
    /// Borrows `rgb` and optional `prev_state_json`; returns a JVM-managed UTF-8 JSON envelope.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativeDetectLivePreviewRgb<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        rgb: JByteArray<'local>,
        width: jint,
        height: jint,
        layout_hint: jint,
        prev_state_json: JString<'local>,
    ) -> jstring {
        let json = run_json_ffi(|| {
            if width <= 0 || height <= 0 {
                return Err(format!("invalid dimensions {width}x{height}"));
            }
            if layout_hint < 0 {
                return Err(format!("invalid layout_hint {layout_hint}"));
            }
            let bytes = read_byte_array(&env, &rgb, "rgb")?;
            let prev = read_optional_string(&mut env, &prev_state_json, "prevStateJson")?;
            dispatch_detect_live_preview_rgb(
                &bytes,
                width as u32,
                height as u32,
                layout_hint as u32,
                prev.as_deref(),
            )
        });
        to_jstring(&mut env, &json)
    }

    /// JNI entry for `ScanEngineNative.nativeDetectLivePreviewEncoded(...)`.
    /// Borrows `image_bytes` and optional `prev_state_json`; returns a JVM-managed JSON envelope.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativeDetectLivePreviewEncoded<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        image_bytes: JByteArray<'local>,
        layout_hint: jint,
        prev_state_json: JString<'local>,
    ) -> jstring {
        let json = run_json_ffi(|| {
            if layout_hint < 0 {
                return Err(format!("invalid layout_hint {layout_hint}"));
            }
            let bytes = read_byte_array(&env, &image_bytes, "imageBytes")?;
            let prev = read_optional_string(&mut env, &prev_state_json, "prevStateJson")?;
            dispatch_detect_live_preview_encoded(&bytes, layout_hint as u32, prev.as_deref())
        });
        to_jstring(&mut env, &json)
    }

    /// JNI entry for `ScanEngineNative.nativeClassifyPageLayoutRgb(...)`.
    /// Borrows `rgb`; returns a JVM-managed JSON envelope.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativeClassifyPageLayoutRgb<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        rgb: JByteArray<'local>,
        width: jint,
        height: jint,
    ) -> jstring {
        let json = run_json_ffi(|| {
            if width <= 0 || height <= 0 {
                return Err(format!("invalid dimensions {width}x{height}"));
            }
            let bytes = read_byte_array(&env, &rgb, "rgb")?;
            dispatch_classify_page_layout_rgb(&bytes, width as u32, height as u32)
        });
        to_jstring(&mut env, &json)
    }

    /// JNI entry for `ScanEngineNative.nativeClassifyPageLayoutEncoded(...)`.
    /// Borrows `image_bytes`; returns a JVM-managed JSON envelope.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativeClassifyPageLayoutEncoded<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        image_bytes: JByteArray<'local>,
    ) -> jstring {
        let json = run_json_ffi(|| {
            let bytes = read_byte_array(&env, &image_bytes, "imageBytes")?;
            dispatch_classify_page_layout_encoded(&bytes)
        });
        to_jstring(&mut env, &json)
    }

    /// JNI entry for `ScanEngineNative.nativePageFingerprintRgb(...)`.
    /// Borrows `rgb`; returns a JVM-managed JSON envelope.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativePageFingerprintRgb<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        rgb: JByteArray<'local>,
        width: jint,
        height: jint,
    ) -> jstring {
        let json = run_json_ffi(|| {
            if width <= 0 || height <= 0 {
                return Err(format!("invalid dimensions {width}x{height}"));
            }
            let bytes = read_byte_array(&env, &rgb, "rgb")?;
            dispatch_page_fingerprint_rgb(&bytes, width as u32, height as u32)
        });
        to_jstring(&mut env, &json)
    }

    /// JNI entry for `ScanEngineNative.nativePageFingerprintEncoded(...)`.
    /// Borrows `image_bytes`; returns a JVM-managed JSON envelope.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativePageFingerprintEncoded<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        image_bytes: JByteArray<'local>,
    ) -> jstring {
        let json = run_json_ffi(|| {
            let bytes = read_byte_array(&env, &image_bytes, "imageBytes")?;
            dispatch_page_fingerprint_encoded(&bytes)
        });
        to_jstring(&mut env, &json)
    }

    /// JNI entry for `ScanEngineNative.nativeComparePageFingerprints(...)`.
    /// Borrows `a_json` and `b_json`; returns a JVM-managed JSON envelope.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativeComparePageFingerprints<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        a_json: JString<'local>,
        b_json: JString<'local>,
    ) -> jstring {
        let json = run_json_ffi(|| {
            let a = read_required_string(&mut env, &a_json, "aJson")?;
            let b = read_required_string(&mut env, &b_json, "bJson")?;
            dispatch_compare_page_fingerprints(&a, &b)
        });
        to_jstring(&mut env, &json)
    }

    /// JNI entry for `ScanEngineNative.nativeCheckPossibleDuplicate(...)`.
    /// Borrows `image_a` and `image_b`; returns a JVM-managed JSON envelope.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativeCheckPossibleDuplicate<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        image_a: JByteArray<'local>,
        image_b: JByteArray<'local>,
    ) -> jstring {
        let json = run_json_ffi(|| {
            let a = read_byte_array(&env, &image_a, "imageA")?;
            let b = read_byte_array(&env, &image_b, "imageB")?;
            dispatch_check_possible_duplicate(&a, &b)
        });
        to_jstring(&mut env, &json)
    }

    /// JNI entry for `ScanEngineNative.nativeEvaluatePageTurn(...)`.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativeEvaluatePageTurn<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        state_json: JString<'local>,
        input_json: JString<'local>,
    ) -> jstring {
        let json = run_json_ffi(|| {
            let state = read_optional_string(&mut env, &state_json, "stateJson")?;
            let input = read_required_string(&mut env, &input_json, "inputJson")?;
            dispatch_evaluate_page_turn(state.as_deref(), &input)
        });
        to_jstring(&mut env, &json)
    }

    /// JNI entry for `ScanEngineNative.nativeConfirmPageTurnCapture(...)`.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativeConfirmPageTurnCapture<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        state_json: JString<'local>,
        last_fp_json: JString<'local>,
        current_fp_json: JString<'local>,
        now_ms: jlong,
    ) -> jstring {
        let json = run_json_ffi(|| {
            let state = read_optional_string(&mut env, &state_json, "stateJson")?;
            let last_fp = read_required_string(&mut env, &last_fp_json, "lastFpJson")?;
            let current_fp = read_required_string(&mut env, &current_fp_json, "currentFpJson")?;
            let now = now_ms.max(0) as u64;
            dispatch_confirm_page_turn_capture(state.as_deref(), &last_fp, &current_fp, now)
        });
        to_jstring(&mut env, &json)
    }

    /// JNI entry for `ScanEngineNative.nativePageTurnAfterCapture(...)`.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ieumoffice_mobile_plugin_ScanEngineNative_nativePageTurnAfterCapture<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        now_ms: jlong,
    ) -> jstring {
        let json = run_json_ffi(|| dispatch_page_turn_after_capture(now_ms.max(0) as u64));
        to_jstring(&mut env, &json)
    }
}
