#ifndef IEUM_SCAN_ENGINE_H
#define IEUM_SCAN_ENGINE_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Layout hint constants matching `scan_ffi.rs`. */
#define IEUM_SCAN_LAYOUT_HINT_AUTO 0u
#define IEUM_SCAN_LAYOUT_HINT_SINGLE 1u
#define IEUM_SCAN_LAYOUT_HINT_SPREAD 2u

/**
 * Heap-allocated UTF-8 JSON buffer returned by `ieum_scan_*` C ABI functions.
 *
 * Ownership contract:
 * - Rust allocates `ptr` (of exact byte length `len`, not NUL-terminated) and
 *   transfers ownership to the caller.
 * - The caller MUST release every non-null buffer exactly once by calling
 *   `ieum_scan_free_buffer(buf)`.
 * - All input pointers passed into `ieum_scan_*` functions are borrowed only
 *   for the duration of the call; Rust never retains or frees caller inputs.
 */
typedef struct IeumScanBuffer {
    uint8_t *ptr;
    size_t len;
} IeumScanBuffer;

/**
 * Returns the Rust `scan-engine` settings/ABI version (non-zero).
 */
uint32_t ieum_scan_engine_version(void);

/**
 * Releases a buffer allocated by an `ieum_scan_*` function.
 * Passing `ptr == NULL` or `len == 0` is a safe no-op.
 * Calling this more than once on the same non-null buffer is undefined behavior.
 */
void ieum_scan_free_buffer(IeumScanBuffer buf);

/**
 * Runs real-time page boundary, spine, stability, scene-change, and guidance
 * detection on a packed 8-bit RGB preview frame (`width * height * 3` bytes).
 *
 * `prev_state_json_ptr` may be NULL (with `prev_state_json_len == 0`) on the
 * first frame. Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_detect_live_preview_rgb(
    const uint8_t *rgb_ptr,
    size_t rgb_len,
    uint32_t width,
    uint32_t height,
    uint32_t layout_hint,
    const uint8_t *prev_state_json_ptr,
    size_t prev_state_json_len
);

/**
 * Runs real-time page boundary detection on an encoded JPEG/PNG preview image.
 *
 * `prev_state_json_ptr` may be NULL (with `prev_state_json_len == 0`) on the
 * first frame. Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_detect_live_preview_encoded(
    const uint8_t *image_ptr,
    size_t image_len,
    uint32_t layout_hint,
    const uint8_t *prev_state_json_ptr,
    size_t prev_state_json_len
);

/**
 * Automatically classifies a packed 8-bit RGB frame as single page or spread.
 * Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_classify_page_layout_rgb(
    const uint8_t *rgb_ptr,
    size_t rgb_len,
    uint32_t width,
    uint32_t height
);

/**
 * Automatically classifies an encoded JPEG/PNG capture as single page or spread.
 * Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_classify_page_layout_encoded(
    const uint8_t *image_ptr,
    size_t image_len
);

/**
 * Computes a compact illumination-invariant page fingerprint from packed RGB.
 * Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_page_fingerprint_rgb(
    const uint8_t *rgb_ptr,
    size_t rgb_len,
    uint32_t width,
    uint32_t height
);

/**
 * Computes a compact illumination-invariant page fingerprint from encoded JPEG/PNG.
 * Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_page_fingerprint_encoded(
    const uint8_t *image_ptr,
    size_t image_len
);

/**
 * Compares two serialized `PageFingerprint` JSON buffers for duplicate detection.
 * Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_compare_page_fingerprints(
    const uint8_t *a_json_ptr,
    size_t a_json_len,
    const uint8_t *b_json_ptr,
    size_t b_json_len
);

/**
 * Compares two encoded JPEG/PNG captures directly to check for duplicate pages.
 * Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_check_possible_duplicate(
    const uint8_t *image_a_ptr,
    size_t image_a_len,
    const uint8_t *image_b_ptr,
    size_t image_b_len
);

/**
 * Advances the deterministic page-turn auto-capture state machine by one frame.
 * `state_json_ptr` may be NULL (with `state_json_len == 0`) to start from default state.
 * Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_evaluate_page_turn(
    const uint8_t *state_json_ptr,
    size_t state_json_len,
    const uint8_t *input_json_ptr,
    size_t input_json_len
);

/**
 * Confirms a candidate page-turn auto-capture against the last captured fingerprint.
 * Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_confirm_page_turn_capture(
    const uint8_t *state_json_ptr,
    size_t state_json_len,
    const uint8_t *last_fp_json_ptr,
    size_t last_fp_json_len,
    const uint8_t *current_fp_json_ptr,
    size_t current_fp_json_len,
    uint64_t now_ms
);

/**
 * Returns the post-capture `PageTurnState` (`waiting-for-turn` with cooldown).
 * Returns a caller-owned UTF-8 JSON envelope buffer.
 */
IeumScanBuffer ieum_scan_page_turn_after_capture(uint64_t now_ms);

#ifdef __cplusplus
}
#endif

#endif /* IEUM_SCAN_ENGINE_H */
