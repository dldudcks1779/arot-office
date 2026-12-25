package com.ieumoffice.mobile.plugin

/**
 * Direct JNI bridge from Android native camera code into the single on-device Rust
 * `scan-engine` compiled into Tauri's `libieumoffice_mobile_lib.so`.
 *
 * Memory ownership:
 * - All input [ByteArray] and [String] arguments are borrowed by Rust only for the
 *   duration of the native call and remain managed by the ART garbage collector.
 * - All returned [String] payloads are newly allocated JVM UTF-8 JSON envelopes
 *   (`{"ok":true,"data":...}` or `{"ok":false,"error":"..."}`) managed by ART;
 *   callers do not free them manually.
 */
object ScanEngineNative {
    const val LAYOUT_HINT_AUTO: Int = 0
    const val LAYOUT_HINT_SINGLE: Int = 1
    const val LAYOUT_HINT_SPREAD: Int = 2

    init {
        System.loadLibrary("ieumoffice_mobile_lib")
    }

    /** Returns the Rust `scan-engine` format/ABI version for link verification. */
    @JvmStatic
    external fun nativeEngineVersion(): Int

    /**
     * Runs real-time page boundary, spine, temporal stability, scene-change, and guidance
     * detection on a packed 8-bit RGB preview frame (`width * height * 3` bytes).
     */
    @JvmStatic
    external fun nativeDetectLivePreviewRgb(
        rgb: ByteArray,
        width: Int,
        height: Int,
        layoutHint: Int,
        prevStateJson: String?,
    ): String

    /**
     * Runs real-time page boundary detection on an encoded JPEG/PNG preview image.
     */
    @JvmStatic
    external fun nativeDetectLivePreviewEncoded(
        imageBytes: ByteArray,
        layoutHint: Int,
        prevStateJson: String?,
    ): String

    /**
     * Automatically classifies a packed 8-bit RGB frame as a single page or two-page spread.
     */
    @JvmStatic
    external fun nativeClassifyPageLayoutRgb(
        rgb: ByteArray,
        width: Int,
        height: Int,
    ): String

    /**
     * Automatically classifies an encoded JPEG/PNG capture as a single page or two-page spread.
     */
    @JvmStatic
    external fun nativeClassifyPageLayoutEncoded(
        imageBytes: ByteArray,
    ): String

    /**
     * Computes a compact illumination-invariant page fingerprint from a packed 8-bit RGB frame.
     */
    @JvmStatic
    external fun nativePageFingerprintRgb(
        rgb: ByteArray,
        width: Int,
        height: Int,
    ): String

    /**
     * Computes a compact illumination-invariant page fingerprint from an encoded JPEG/PNG capture.
     */
    @JvmStatic
    external fun nativePageFingerprintEncoded(
        imageBytes: ByteArray,
    ): String

    /**
     * Compares two serialized `PageFingerprint` JSON strings for duplicate-page detection.
     */
    @JvmStatic
    external fun nativeComparePageFingerprints(
        aJson: String,
        bJson: String,
    ): String

    /**
     * Compares two encoded JPEG/PNG captures directly to check for duplicate pages.
     */
    @JvmStatic
    external fun nativeCheckPossibleDuplicate(
        imageA: ByteArray,
        imageB: ByteArray,
    ): String

    /**
     * Advances the page-turn auto-capture state machine by one live preview frame.
     */
    @JvmStatic
    external fun nativeEvaluatePageTurn(
        stateJson: String?,
        inputJson: String,
    ): String

    /**
     * Confirms a candidate page-turn auto-capture against the previous page fingerprint.
     */
    @JvmStatic
    external fun nativeConfirmPageTurnCapture(
        stateJson: String?,
        lastFpJson: String,
        currentFpJson: String,
        nowMs: Long,
    ): String

    /**
     * Returns the post-capture page-turn state (`waiting-for-turn` with cooldown).
     */
    @JvmStatic
    external fun nativePageTurnAfterCapture(
        nowMs: Long,
    ): String

    fun engineVersion(): Int = nativeEngineVersion()

    fun detectLivePreviewRgb(
        rgb: ByteArray,
        width: Int,
        height: Int,
        layoutHint: Int = LAYOUT_HINT_AUTO,
        prevStateJson: String? = null,
    ): String = nativeDetectLivePreviewRgb(rgb, width, height, layoutHint, prevStateJson)

    fun detectLivePreviewEncoded(
        imageBytes: ByteArray,
        layoutHint: Int = LAYOUT_HINT_AUTO,
        prevStateJson: String? = null,
    ): String = nativeDetectLivePreviewEncoded(imageBytes, layoutHint, prevStateJson)

    fun classifyPageLayoutRgb(rgb: ByteArray, width: Int, height: Int): String =
        nativeClassifyPageLayoutRgb(rgb, width, height)

    fun classifyPageLayoutEncoded(imageBytes: ByteArray): String =
        nativeClassifyPageLayoutEncoded(imageBytes)

    fun pageFingerprintRgb(rgb: ByteArray, width: Int, height: Int): String =
        nativePageFingerprintRgb(rgb, width, height)

    fun pageFingerprintEncoded(imageBytes: ByteArray): String =
        nativePageFingerprintEncoded(imageBytes)

    fun comparePageFingerprints(aJson: String, bJson: String): String =
        nativeComparePageFingerprints(aJson, bJson)

    fun checkPossibleDuplicate(imageA: ByteArray, imageB: ByteArray): String =
        nativeCheckPossibleDuplicate(imageA, imageB)

    fun evaluatePageTurn(stateJson: String?, inputJson: String): String =
        nativeEvaluatePageTurn(stateJson, inputJson)

    fun confirmPageTurnCapture(
        stateJson: String?,
        lastFpJson: String,
        currentFpJson: String,
        nowMs: Long,
    ): String = nativeConfirmPageTurnCapture(stateJson, lastFpJson, currentFpJson, nowMs)

    fun pageTurnAfterCapture(nowMs: Long): String =
        nativePageTurnAfterCapture(nowMs)
}
