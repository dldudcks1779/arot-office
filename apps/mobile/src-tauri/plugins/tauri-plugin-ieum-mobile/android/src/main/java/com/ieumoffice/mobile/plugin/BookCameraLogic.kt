package com.ieumoffice.mobile.plugin

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.media.ExifInterface
import android.os.StatFs
import android.util.Size
import androidx.camera.core.ImageProxy
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Centralized tunable parameters for Android book camera capture and on-device analysis
 * (spec section 14).
 */
internal object BookCameraTuning {
    /** Cap still-capture resolution around 12 MP (covers standard 4032x3024 and 4000x3000 sensors). */
    const val MAX_CAPTURE_PIXELS: Long = 12_500_000L

    /** Preferred still-capture size within the ~12 MP cap. */
    val TARGET_CAPTURE_SIZE: Size = Size(4032, 3024)

    /** Long-edge pixel cap for single-pass downscaled decode used by layout and duplicate checks. */
    const val CAPTURE_ANALYSIS_MAX_LONG_SIDE: Int = 1024

    /** Long-edge pixel cap for real-time live preview frame analysis. */
    const val LIVE_PREVIEW_MAX_LONG_SIDE: Int = 320

    /** Minimum interval between live preview frame analyses (ms). */
    const val ANALYSIS_MIN_INTERVAL_MS: Long = 140L

    /**
     * Filters supported CameraX capture sizes to stay at or below [MAX_CAPTURE_PIXELS], preferring
     * the highest-resolution option within that cap. Falls back to the smallest supported sizes if
     * every reported size exceeds the cap so camera binding never fails.
     */
    fun filterCaptureSizes(supportedSizes: List<Size>): List<Size> {
        if (supportedSizes.isEmpty()) return supportedSizes
        val withinCap = supportedSizes
            .filter { it.width.toLong() * it.height.toLong() <= MAX_CAPTURE_PIXELS }
            .sortedByDescending { it.width.toLong() * it.height.toLong() }
        if (withinCap.isNotEmpty()) return withinCap
        return supportedSizes.sortedBy { it.width.toLong() * it.height.toLong() }
    }
}

internal data class NormalizedPoint(val x: Float, val y: Float)

internal data class NormalizedQuad(
    val topLeft: NormalizedPoint,
    val topRight: NormalizedPoint,
    val bottomRight: NormalizedPoint,
    val bottomLeft: NormalizedPoint,
)

internal data class NormalizedSpine(val topX: Double, val bottomX: Double)

internal data class LivePreviewResult(
    val pages: List<NormalizedQuad>,
    val spine: NormalizedSpine?,
    val detectedLayout: String,
    val confidence: Double,
    val stability: Double,
    val sceneChange: Double,
    val guidance: String,
    val frameStateJson: String?,
)

internal data class LayoutClassificationResult(
    val layout: String,
    val spine: NormalizedSpine?,
)

internal data class CaptureSlot(
    val index: Int,
    val tempJpeg: File,
    val finalJpeg: File,
    val tempMeta: File,
    val finalMeta: File,
)

internal data class RgbFrame(
    val bytes: ByteArray,
    val width: Int,
    val height: Int,
)

internal data class PageTurnDecisionResult(
    val action: String,
    val nextStateJson: String,
    val nextPhase: String,
)

internal data class PageTurnConfirmResult(
    val shouldCapture: Boolean,
    val nextStateJson: String,
    val nextPhase: String,
)

/**
 * JSON envelope parsers for [ScanEngineNative] responses.
 */
internal object ScanEngineJson {
    private fun parsePoint(obj: JSONObject?): NormalizedPoint? {
        if (obj == null) return null
        val x = obj.optDouble("x", Double.NaN)
        val y = obj.optDouble("y", Double.NaN)
        if (!x.isFinite() || !y.isFinite()) return null
        return NormalizedPoint(x.toFloat().coerceIn(0f, 1f), y.toFloat().coerceIn(0f, 1f))
    }

    private fun parseQuad(obj: JSONObject?): NormalizedQuad? {
        if (obj == null) return null
        val tl = parsePoint(obj.optJSONObject("topLeft")) ?: return null
        val tr = parsePoint(obj.optJSONObject("topRight")) ?: return null
        val br = parsePoint(obj.optJSONObject("bottomRight")) ?: return null
        val bl = parsePoint(obj.optJSONObject("bottomLeft")) ?: return null
        return NormalizedQuad(tl, tr, br, bl)
    }

    private fun parseSpine(obj: JSONObject?): NormalizedSpine? {
        if (obj == null) return null
        val topX = obj.optDouble("topX", Double.NaN)
        val bottomX = obj.optDouble("bottomX", Double.NaN)
        if (!topX.isFinite() || !bottomX.isFinite()) return null
        if (topX <= 0.0 || topX >= 1.0 || bottomX <= 0.0 || bottomX >= 1.0) return null
        return NormalizedSpine(topX, bottomX)
    }

    fun parseLivePreview(envelopeJson: String): LivePreviewResult? {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return null
            val data = env.optJSONObject("data") ?: return null
            val pagesArr = data.optJSONArray("pages")
            val pages = ArrayList<NormalizedQuad>(2)
            if (pagesArr != null) {
                for (i in 0 until pagesArr.length()) {
                    parseQuad(pagesArr.optJSONObject(i))?.let { pages.add(it) }
                }
            }
            val spine = parseSpine(data.optJSONObject("spine"))
            val detectedLayout = when (data.optString("detectedLayout", "spread")) {
                BookCameraSettingsState.LAYOUT_SINGLE -> BookCameraSettingsState.LAYOUT_SINGLE
                else -> BookCameraSettingsState.LAYOUT_SPREAD
            }
            val confidence = data.optDouble("confidence", 0.0)
            val stability = data.optDouble("stability", 0.0)
            val sceneChange = data.optDouble("sceneChange", 0.0)
            val guidance = data.optString("guidance", "no-page")
            val frameState = data.optJSONObject("frameState")?.toString()
            LivePreviewResult(
                pages = pages,
                spine = spine,
                detectedLayout = detectedLayout,
                confidence = if (confidence.isFinite()) confidence else 0.0,
                stability = if (stability.isFinite()) stability else 0.0,
                sceneChange = if (sceneChange.isFinite()) sceneChange else 0.0,
                guidance = guidance,
                frameStateJson = frameState,
            )
        } catch (_: Exception) {
            null
        }
    }

    fun parseClassifyLayout(envelopeJson: String): LayoutClassificationResult? {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return null
            val data = env.optJSONObject("data") ?: return null
            val layout = when (data.optString("layout", "")) {
                BookCameraSettingsState.LAYOUT_SINGLE -> BookCameraSettingsState.LAYOUT_SINGLE
                BookCameraSettingsState.LAYOUT_SPREAD -> BookCameraSettingsState.LAYOUT_SPREAD
                else -> return null
            }
            val spine = parseSpine(data.optJSONObject("spine"))
            LayoutClassificationResult(layout = layout, spine = spine)
        } catch (_: Exception) {
            null
        }
    }

    fun parseFingerprintDataJson(envelopeJson: String): String? {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return null
            env.optJSONObject("data")?.toString()
        } catch (_: Exception) {
            null
        }
    }

    fun parseIsPossibleDuplicate(envelopeJson: String): Boolean {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return false
            val data = env.optJSONObject("data") ?: return false
            data.optBoolean("isPossibleDuplicate", false)
        } catch (_: Exception) {
            false
        }
    }

    fun parsePageTurnDecision(envelopeJson: String): PageTurnDecisionResult? {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return null
            val data = env.optJSONObject("data") ?: return null
            val nextState = data.optJSONObject("nextState") ?: return null
            val action = data.optString("action", "none")
            val phase = nextState.optString("phase", "awaiting-first-stable")
            PageTurnDecisionResult(
                action = action,
                nextStateJson = nextState.toString(),
                nextPhase = phase,
            )
        } catch (_: Exception) {
            null
        }
    }

    fun parsePageTurnConfirm(envelopeJson: String): PageTurnConfirmResult? {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return null
            val data = env.optJSONObject("data") ?: return null
            val nextState = data.optJSONObject("nextState") ?: return null
            val shouldCapture = data.optBoolean("shouldCapture", false)
            val phase = nextState.optString("phase", "waiting-for-turn")
            PageTurnConfirmResult(
                shouldCapture = shouldCapture,
                nextStateJson = nextState.toString(),
                nextPhase = phase,
            )
        } catch (_: Exception) {
            null
        }
    }

    fun parsePageTurnStateEnvelope(envelopeJson: String): Pair<String, String>? {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return null
            val data = env.optJSONObject("data") ?: return null
            val phase = data.optString("phase", "waiting-for-turn")
            data.toString() to phase
        } catch (_: Exception) {
            null
        }
    }
}

/**
 * State machine for page-turn auto-capture (spec section 5.3).
 *
 * Delegates all threshold, sustained-motion, and pre-capture duplicate decisions
 * to the shared on-device Rust `scan-engine` via [ScanEngineNative] so Android and
 * iOS enforce identical rules.
 */
internal class PageTurnTrigger {
    enum class Action {
        NONE,
        CHECK_DUPLICATE_THEN_CAPTURE,
        CAPTURE,
    }

    companion object {
        private const val PHASE_AWAITING_FIRST_STABLE = "awaiting-first-stable"
        private const val PHASE_WAITING_FOR_TURN = "waiting-for-turn"
    }

    private var stateJson: String? = null
    private var phase: String = PHASE_AWAITING_FIRST_STABLE

    @Synchronized
    fun isWaitingForTurn(): Boolean = phase == PHASE_WAITING_FOR_TURN

    @Synchronized
    fun reset() {
        stateJson = null
        phase = PHASE_AWAITING_FIRST_STABLE
    }

    @Synchronized
    fun onManualCapture(nowMs: Long) {
        applyAfterCapture(nowMs)
    }

    @Synchronized
    fun onCaptureCommitted(nowMs: Long) {
        applyAfterCapture(nowMs)
    }

    private fun applyAfterCapture(nowMs: Long) {
        val parsed = ScanEngineJson.parsePageTurnStateEnvelope(
            ScanEngineNative.pageTurnAfterCapture(nowMs.coerceAtLeast(0L)),
        )
        if (parsed != null) {
            stateJson = parsed.first
            phase = parsed.second
        } else {
            phase = PHASE_WAITING_FOR_TURN
        }
    }

    @Synchronized
    fun onFrame(result: LivePreviewResult, nowMs: Long, hasPreviousCapture: Boolean): Action {
        val inputJson = JSONObject().apply {
            put("hasPage", result.pages.isNotEmpty())
            put("guidance", result.guidance)
            put("stability", if (result.stability.isFinite()) result.stability else 0.0)
            put("sceneChange", if (result.sceneChange.isFinite()) result.sceneChange else 0.0)
            put("nowMs", nowMs.coerceAtLeast(0L))
            put("hasPreviousCapture", hasPreviousCapture)
        }.toString()

        val parsed = ScanEngineJson.parsePageTurnDecision(
            ScanEngineNative.evaluatePageTurn(stateJson, inputJson),
        ) ?: return Action.NONE

        stateJson = parsed.nextStateJson
        phase = parsed.nextPhase
        return when (parsed.action) {
            "capture" -> Action.CAPTURE
            "check-duplicate-then-capture" -> Action.CHECK_DUPLICATE_THEN_CAPTURE
            else -> Action.NONE
        }
    }

    @Synchronized
    fun confirmAfterDuplicateCheck(
        lastCapturedFpJson: String,
        currentPreviewFpJson: String,
        nowMs: Long,
    ): Boolean {
        val parsed = ScanEngineJson.parsePageTurnConfirm(
            ScanEngineNative.confirmPageTurnCapture(
                stateJson = stateJson,
                lastFpJson = lastCapturedFpJson,
                currentFpJson = currentPreviewFpJson,
                nowMs = nowMs.coerceAtLeast(0L),
            ),
        ) ?: return false
        stateJson = parsed.nextStateJson
        phase = parsed.nextPhase
        return parsed.shouldCapture
    }
}

/**
 * Checks remaining disk space before each capture (spec sections 5.3, 11, 14).
 */
internal object StorageGuard {
    // Tunable minimum free space headroom to safely store a full-resolution JPEG + metadata.
    const val MIN_FREE_BYTES_FOR_CAPTURE: Long = 40L * 1024L * 1024L

    fun availableBytesFor(targetDir: File): Long {
        var dir: File? = targetDir
        while (dir != null && !dir.exists()) {
            dir = dir.parentFile
        }
        if (dir == null) return 0L
        return try {
            StatFs(dir.absolutePath).availableBytes
        } catch (_: Exception) {
            Long.MAX_VALUE
        }
    }

    fun hasEnoughStorage(targetDir: File): Boolean =
        availableBytesFor(targetDir) >= MIN_FREE_BYTES_FOR_CAPTURE
}

/**
 * Serializes sidecar metadata matching `draft_store.rs`'s `IncomingSidecarMeta` (`<stem>.meta.json`).
 */
internal object CaptureMetadataBuilder {
    const val SETTINGS_FORMAT_VERSION = 1

    fun buildSidecarJson(
        resolvedLayout: String,
        split: NormalizedSpine?,
        fingerRemoval: Boolean,
        spreadOrder: String,
        possibleDuplicate: Boolean,
    ): String {
        val layout = when (resolvedLayout) {
            BookCameraSettingsState.LAYOUT_SINGLE -> BookCameraSettingsState.LAYOUT_SINGLE
            else -> BookCameraSettingsState.LAYOUT_SPREAD
        }
        val order = BookCameraSettingsState.normalizeSpreadOrder(spreadOrder)
        val settingsObj = JSONObject().apply {
            put("formatVersion", SETTINGS_FORMAT_VERSION)
            put("kind", "book")
            put("layout", layout)
            if (layout == BookCameraSettingsState.LAYOUT_SPREAD && split != null &&
                split.topX.isFinite() && split.bottomX.isFinite() &&
                split.topX > 0.0 && split.topX < 1.0 &&
                split.bottomX > 0.0 && split.bottomX < 1.0
            ) {
                put(
                    "split",
                    JSONObject().apply {
                        put("topX", split.topX)
                        put("bottomX", split.bottomX)
                    },
                )
            } else {
                put("split", JSONObject.NULL)
            }
            put("finger", fingerRemoval)
            put("order", order)
        }
        return JSONObject().apply {
            put("origin", "book-camera")
            put("settings", settingsObj)
            put("possibleDuplicate", possibleDuplicate)
        }.toString()
    }
}

/**
 * Writes each captured original and its `.meta.json` sidecar atomically into `incoming/`.
 *
 * Crash safety (spec section 11):
 * 1. CameraX writes JPEG into `.shot-NNNN.jpg.tmp` (ignored & swept by `ingest_incoming` if
 *    the process dies mid-write).
 * 2. Metadata is written and fsynced to `.shot-NNNN.meta.json.tmp` and renamed to
 *    `shot-NNNN.meta.json` first (orphaned sidecars without a paired image are cleaned by Rust).
 * 3. `.shot-NNNN.jpg.tmp` is renamed to `shot-NNNN.jpg` last, making the capture atomically visible.
 */
internal class AtomicCaptureWriter(private val incomingDir: File) {
    private var nextIndex: Int = scanStartingIndex(incomingDir)

    @Synchronized
    fun allocateSlot(): CaptureSlot {
        if (!incomingDir.exists()) {
            incomingDir.mkdirs()
        }
        val index = nextIndex
        nextIndex += 1
        val stem = String.format(Locale.US, "shot-%04d", index)
        return CaptureSlot(
            index = index,
            tempJpeg = File(incomingDir, ".$stem.jpg.tmp"),
            finalJpeg = File(incomingDir, "$stem.jpg"),
            tempMeta = File(incomingDir, ".$stem.meta.json.tmp"),
            finalMeta = File(incomingDir, "$stem.meta.json"),
        )
    }

    fun commit(slot: CaptureSlot, sidecarMetaJson: String): Boolean {
        return try {
            FileOutputStream(slot.tempMeta).use { out ->
                out.write(sidecarMetaJson.toByteArray(Charsets.UTF_8))
                out.flush()
                out.fd.sync()
            }
            if (!renameOrCopy(slot.tempMeta, slot.finalMeta)) {
                cleanupTemp(slot)
                return false
            }
            if (!renameOrCopy(slot.tempJpeg, slot.finalJpeg)) {
                slot.finalMeta.delete()
                cleanupTemp(slot)
                return false
            }
            true
        } catch (_: Exception) {
            slot.finalMeta.delete()
            cleanupTemp(slot)
            false
        }
    }

    fun cleanupTemp(slot: CaptureSlot) {
        slot.tempJpeg.delete()
        slot.tempMeta.delete()
    }

    /** Counts completed `shot-NNNN.(jpg|jpeg|png)` captures currently committed in `incoming/`. */
    fun countCompletedShots(): Int = countCompletedShotsIn(incomingDir)

    private fun renameOrCopy(src: File, dest: File): Boolean {
        if (src.renameTo(dest)) return true
        return try {
            src.inputStream().use { input ->
                FileOutputStream(dest).use { output ->
                    input.copyTo(output)
                    output.flush()
                    output.fd.sync()
                }
            }
            src.delete()
            true
        } catch (_: Exception) {
            dest.delete()
            false
        }
    }

    companion object {
        private val SHOT_PATTERN = Regex("^shot-(\\d+)\\.(jpg|jpeg|png)$", RegexOption.IGNORE_CASE)

        fun countCompletedShotsIn(dir: File): Int {
            val files = dir.listFiles() ?: return 0
            var count = 0
            for (file in files) {
                if (file.isFile && SHOT_PATTERN.matches(file.name)) {
                    count += 1
                }
            }
            return count
        }

        private fun scanStartingIndex(dir: File): Int {
            val files = dir.listFiles() ?: return 1
            var highest = 0
            for (file in files) {
                val match = SHOT_PATTERN.matchEntire(file.name) ?: continue
                val n = match.groupValues[1].toIntOrNull() ?: continue
                if (n > highest) highest = n
            }
            return highest + 1
        }
    }
}

/**
 * Decodes a captured JPEG file once into a downscaled, EXIF-upright packed 8-bit RGB buffer so
 * auto-layout classification and duplicate fingerprinting share a single lightweight decode instead
 * of decoding a full-resolution photo twice.
 */
internal object CaptureImageDecoder {
    fun decodeDownscaledUprightRgb(
        file: File,
        maxLongSide: Int = BookCameraTuning.CAPTURE_ANALYSIS_MAX_LONG_SIDE,
    ): RgbFrame? {
        if (!file.isFile || file.length() <= 0L || maxLongSide <= 0) return null
        val path = file.absolutePath

        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(path, bounds)
        val rawW = bounds.outWidth
        val rawH = bounds.outHeight
        if (rawW <= 0 || rawH <= 0) return null

        val longest = max(rawW, rawH)
        var sampleSize = 1
        while (longest / (sampleSize * 2) >= maxLongSide) {
            sampleSize *= 2
        }

        val decodeOpts = BitmapFactory.Options().apply {
            inSampleSize = sampleSize
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded = BitmapFactory.decodeFile(path, decodeOpts) ?: return null
        var upright: Bitmap = decoded
        try {
            val orientation = try {
                ExifInterface(path).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL,
                )
            } catch (_: Exception) {
                ExifInterface.ORIENTATION_NORMAL
            }

            val matrix = Matrix()
            when (orientation) {
                ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
                ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
                ExifInterface.ORIENTATION_FLIP_VERTICAL -> {
                    matrix.setRotate(180f)
                    matrix.postScale(-1f, 1f)
                }
                ExifInterface.ORIENTATION_TRANSPOSE -> {
                    matrix.setRotate(90f)
                    matrix.postScale(-1f, 1f)
                }
                ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
                ExifInterface.ORIENTATION_TRANSVERSE -> {
                    matrix.setRotate(-90f)
                    matrix.postScale(-1f, 1f)
                }
                ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(270f)
                else -> Unit
            }

            val decLongest = max(decoded.width, decoded.height)
            if (decLongest > maxLongSide) {
                val scale = maxLongSide.toFloat() / decLongest.toFloat()
                matrix.postScale(scale, scale)
            }

            if (!matrix.isIdentity) {
                upright = Bitmap.createBitmap(
                    decoded,
                    0,
                    0,
                    decoded.width,
                    decoded.height,
                    matrix,
                    true,
                )
            }

            val w = upright.width
            val h = upright.height
            if (w <= 0 || h <= 0) return null

            val pixels = IntArray(w * h)
            upright.getPixels(pixels, 0, w, 0, 0, w, h)
            val rgb = ByteArray(w * h * 3)
            var outIdx = 0
            for (px in pixels) {
                rgb[outIdx] = ((px shr 16) and 0xFF).toByte()
                rgb[outIdx + 1] = ((px shr 8) and 0xFF).toByte()
                rgb[outIdx + 2] = (px and 0xFF).toByte()
                outIdx += 3
            }
            return RgbFrame(rgb, w, h)
        } finally {
            if (upright !== decoded) {
                upright.recycle()
            }
            decoded.recycle()
        }
    }
}

/**
 * Converts a CameraX YUV_420_888 [ImageProxy] directly into a downscaled upright
 * packed 8-bit RGB buffer for [ScanEngineNative.detectLivePreviewRgb].
 */
internal object ImageProxyRgbConverter {
    private const val MAX_PREVIEW_LONG_SIDE = BookCameraTuning.LIVE_PREVIEW_MAX_LONG_SIDE

    fun toUprightRgb(image: ImageProxy): RgbFrame? {
        if (image.format != ImageFormat.YUV_420_888 || image.planes.size < 3) return null
        val srcW = image.width
        val srcH = image.height
        if (srcW <= 0 || srcH <= 0) return null

        val longest = max(srcW, srcH)
        val scale = if (longest > MAX_PREVIEW_LONG_SIDE) {
            MAX_PREVIEW_LONG_SIDE.toFloat() / longest.toFloat()
        } else {
            1f
        }
        val sampledW = (srcW * scale).roundToInt().coerceAtLeast(16)
        val sampledH = (srcH * scale).roundToInt().coerceAtLeast(16)
        val rotation = ((image.imageInfo.rotationDegrees % 360) + 360) % 360
        val outW = if (rotation == 90 || rotation == 270) sampledH else sampledW
        val outH = if (rotation == 90 || rotation == 270) sampledW else sampledH

        val yPlane = image.planes[0]
        val uPlane = image.planes[1]
        val vPlane = image.planes[2]
        val yBuf = yPlane.buffer
        val uBuf = uPlane.buffer
        val vBuf = vPlane.buffer
        val yRowStride = yPlane.rowStride
        val yPixelStride = yPlane.pixelStride
        val uRowStride = uPlane.rowStride
        val uPixelStride = uPlane.pixelStride
        val vRowStride = vPlane.rowStride
        val vPixelStride = vPlane.pixelStride

        val out = ByteArray(outW * outH * 3)
        val xStep = srcW.toFloat() / sampledW.toFloat()
        val yStep = srcH.toFloat() / sampledH.toFloat()

        for (sy in 0 until sampledH) {
            val srcY = (sy * yStep).toInt().coerceIn(0, srcH - 1)
            val uvRow = srcY shr 1
            val yRowOffset = srcY * yRowStride
            val uRowOffset = uvRow * uRowStride
            val vRowOffset = uvRow * vRowStride

            for (sx in 0 until sampledW) {
                val srcX = (sx * xStep).toInt().coerceIn(0, srcW - 1)
                val uvCol = srcX shr 1

                val yVal = (yBuf.get(yRowOffset + srcX * yPixelStride).toInt() and 0xFF)
                val uVal = (uBuf.get(uRowOffset + uvCol * uPixelStride).toInt() and 0xFF) - 128
                val vVal = (vBuf.get(vRowOffset + uvCol * vPixelStride).toInt() and 0xFF) - 128

                // Standard integer BT.601 YUV -> RGB conversion.
                val r = (yVal + ((1436 * vVal) shr 10)).coerceIn(0, 255)
                val g = (yVal - ((352 * uVal + 731 * vVal) shr 10)).coerceIn(0, 255)
                val b = (yVal + ((1815 * uVal) shr 10)).coerceIn(0, 255)

                val dx: Int
                val dy: Int
                when (rotation) {
                    90 -> {
                        dx = sampledH - 1 - sy
                        dy = sx
                    }
                    180 -> {
                        dx = sampledW - 1 - sx
                        dy = sampledH - 1 - sy
                    }
                    270 -> {
                        dx = sy
                        dy = sampledW - 1 - sx
                    }
                    else -> {
                        dx = sx
                        dy = sy
                    }
                }
                val dstIdx = (dy * outW + dx) * 3
                out[dstIdx] = r.toByte()
                out[dstIdx + 1] = g.toByte()
                out[dstIdx + 2] = b.toByte()
            }
        }
        return RgbFrame(out, outW, outH)
    }
}
