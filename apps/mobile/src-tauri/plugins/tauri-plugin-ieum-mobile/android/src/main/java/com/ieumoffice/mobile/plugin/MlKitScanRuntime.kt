package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import com.google.mlkit.common.MlKit
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Isolated Google ML Kit runtime. MlKitInitProvider is stripped from the Android manifest so ML Kit
 * is never initialized at app startup; this object initializes ML Kit lazily via
 * [MlKit.initialize] only when the user actually runs Document Scan or on-device OCR.
 */
internal object MlKitScanRuntime {
    private const val THUMB_MAX_PX = 320
    private const val THUMB_JPEG_QUALITY = 80
    private val launchCounter = AtomicInteger(0)

    @Volatile
    private var mlKitInitialized = false

    @Volatile
    private var koreanRecognizer: TextRecognizer? = null

    private fun ensureMlKitInitialized(context: Context) {
        if (mlKitInitialized) return
        synchronized(this) {
            if (mlKitInitialized) return
            try {
                MlKit.initialize(context.applicationContext)
            } catch (err: IllegalStateException) {
                // Treat an already-initialized MlKitContext as a safe no-op.
                if (err.message?.contains("already initialized", ignoreCase = true) != true) {
                    throw err
                }
            }
            mlKitInitialized = true
        }
    }

    internal enum class OcrScript {
        KOREAN_LATIN,
    }

    /**
     * Selects the on-device ML Kit text recognizer script for the requested BCP-47 language hints.
     *
     * Currently only the Korean+Latin v2 module is shipped, so every hint resolves to
     * [OcrScript.KOREAN_LATIN]. When additional script modules are added later, dispatch here
     * from the normalized primary language subtag in priority order.
     */
    internal fun selectOcrScript(preferredLangs: List<String>): OcrScript {
        for (rawTag in preferredLangs) {
            val lang = rawTag.trim().lowercase(Locale.US).substringBefore('-').substringBefore('_')
            if (lang.isEmpty()) continue
            return OcrScript.KOREAN_LATIN
        }
        return OcrScript.KOREAN_LATIN
    }

    private fun getRecognizer(script: OcrScript): TextRecognizer = when (script) {
        OcrScript.KOREAN_LATIN -> getKoreanRecognizer()
    }

    private fun getKoreanRecognizer(): TextRecognizer {
        val existing = koreanRecognizer
        if (existing != null) return existing
        synchronized(this) {
            val again = koreanRecognizer
            if (again != null) return again
            val created = TextRecognition.getClient(KoreanTextRecognizerOptions.Builder().build())
            koreanRecognizer = created
            return created
        }
    }

    fun launchScanner(
        activity: Activity,
        ioExecutor: ExecutorService,
        destDir: String,
        startIndex: Int,
        invoke: Invoke,
    ) {
        val componentActivity = activity as? ComponentActivity
        if (componentActivity == null) {
            invoke.rejectLogged("INTERNAL_ERROR: host activity is not a ComponentActivity")
            return
        }

        try {
            ensureMlKitInitialized(activity.applicationContext)
        } catch (err: Exception) {
            invoke.rejectLogged(classifyMlKitError(err, "failed to initialize ML Kit"))
            return
        }

        val optionsBuilder = GmsDocumentScannerOptions.Builder()
            .setGalleryImportAllowed(true)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)

        val scanner = GmsDocumentScanning.getClient(optionsBuilder.build())
        scanner.getStartScanIntent(activity)
            .addOnSuccessListener { intentSender ->
                activity.runOnUiThread {
                    var launcher: ActivityResultLauncher<IntentSenderRequest>? = null
                    val key = "ieum_doc_scan_${launchCounter.incrementAndGet()}"
                    launcher = componentActivity.activityResultRegistry.register(
                        key,
                        ActivityResultContracts.StartIntentSenderForResult(),
                    ) { result ->
                        launcher?.unregister()
                        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
                            invoke.rejectLogged("USER_CANCELLED: document scanner cancelled")
                            return@register
                        }
                        val scanResult =
                            GmsDocumentScanningResult.fromActivityResultIntent(result.data)
                        val pages = scanResult?.pages
                        if (pages.isNullOrEmpty()) {
                            invoke.rejectLogged("USER_CANCELLED: no pages scanned")
                            return@register
                        }
                        ioExecutor.execute {
                            val appContext = activity.applicationContext
                            try {
                                val outDir = File(destDir)
                                if (!outDir.exists()) outDir.mkdirs()
                                val jsPages = JSArray()
                                pages.forEachIndexed { offset, page ->
                                    val fileName = String.format(
                                        Locale.US,
                                        "page-%03d.jpg",
                                        startIndex + offset,
                                    )
                                    val destFile = File(outDir, fileName)
                                    copyUriToFile(appContext, page.imageUri, destFile)
                                    ScanTempUriGuard.deleteIfOwnedTempUri(
                                        page.imageUri,
                                        appContext.cacheDir,
                                        appContext.filesDir,
                                        exclude = destFile,
                                    )
                                    val (width, height, thumbBase64) = readSizeAndThumb(destFile)
                                    jsPages.put(
                                        JSObject().apply {
                                            put("fileName", fileName)
                                            put("width", width)
                                            put("height", height)
                                            put("thumbBase64", thumbBase64)
                                        },
                                    )
                                }
                                invoke.resolve(JSObject().apply { put("pages", jsPages) })
                            } catch (err: Exception) {
                                invoke.rejectLogged("IO_ERROR: ${err.message ?: "failed to save scan pages"}")
                            } finally {
                                ScanTempUriGuard.deleteIfOwnedTempUri(
                                    scanResult.pdf?.uri,
                                    appContext.cacheDir,
                                    appContext.filesDir,
                                )
                            }
                        }
                    }
                    try {
                        launcher.launch(IntentSenderRequest.Builder(intentSender).build())
                    } catch (err: Exception) {
                        launcher.unregister()
                        invoke.rejectLogged("INTERNAL_ERROR: ${err.message ?: "failed to start scanner"}")
                    }
                }
            }
            .addOnFailureListener { err ->
                invoke.rejectLogged(classifyMlKitError(err, "failed to launch document scanner"))
            }
    }

    fun recognizeText(
        context: Context,
        ioExecutor: ExecutorService,
        imagePath: String,
        preferredLangs: List<String> = emptyList(),
        invoke: Invoke,
    ) {
        ioExecutor.execute {
            try {
                val file = File(imagePath)
                if (!file.isFile) {
                    invoke.rejectLogged("IO_ERROR: scan image file not found")
                    return@execute
                }
                ensureMlKitInitialized(context.applicationContext)
                val inputImage = InputImage.fromFilePath(context, Uri.fromFile(file))
                val rot = inputImage.rotationDegrees
                val displayW = if (rot == 90 || rot == 270) inputImage.height else inputImage.width
                val displayH = if (rot == 90 || rot == 270) inputImage.width else inputImage.height
                val recognizer = getRecognizer(selectOcrScript(preferredLangs))
                recognizer.process(inputImage)
                    .addOnSuccessListener { visionText ->
                        val lines = JSArray()
                        if (displayW > 0 && displayH > 0) {
                            val w = displayW.toDouble()
                            val h = displayH.toDouble()
                            for (block in visionText.textBlocks) {
                                for (line in block.lines) {
                                    val text = line.text.trim()
                                    val rect = line.boundingBox ?: continue
                                    if (text.isEmpty()) continue
                                    val x0 = (rect.left.toDouble() / w).coerceIn(0.0, 1.0)
                                    val x1 = (rect.right.toDouble() / w).coerceIn(0.0, 1.0)
                                    val y0 = (1.0 - rect.bottom.toDouble() / h).coerceIn(0.0, 1.0)
                                    val y1 = (1.0 - rect.top.toDouble() / h).coerceIn(0.0, 1.0)
                                    if (x1 <= x0 || y1 <= y0) continue
                                    val box = JSObject().apply {
                                        put("x0", x0)
                                        put("y0", y0)
                                        put("x1", x1)
                                        put("y1", y1)
                                    }
                                    val entry = JSObject().apply {
                                        put("text", text)
                                        put("box", box)
                                        val conf = line.confidence
                                        if (conf > 0f && conf <= 1f) {
                                            put("confidence", conf.toDouble())
                                        }
                                    }
                                    lines.put(entry)
                                }
                            }
                        }
                        invoke.resolve(JSObject().apply { put("lines", lines) })
                    }
                    .addOnFailureListener { err ->
                        invoke.rejectLogged(classifyMlKitError(err, "text recognition failed"))
                    }
            } catch (err: Exception) {
                invoke.rejectLogged(classifyMlKitError(err, "text recognition failed"))
            }
        }
    }

    private fun classifyMlKitError(err: Throwable, fallback: String): String {
        // the message alone loses the stack; keep it in logcat for field reports
        android.util.Log.w(SCAN_LOG_TAG, fallback, err)
        val msg = err.message ?: fallback
        val lower = msg.lowercase(Locale.US)
        if (err is MlKitException && err.errorCode == MlKitException.UNAVAILABLE) {
            return "OFFLINE_MODEL_REQUIRED: $msg"
        }
        if (
            lower.contains("waiting for the") ||
            lower.contains("module") && (lower.contains("download") || lower.contains("install") || lower.contains("unavailable")) ||
            lower.contains("network") ||
            lower.contains("offline")
        ) {
            return "OFFLINE_MODEL_REQUIRED: $msg"
        }
        if (lower.contains("not available") || lower.contains("unsupported") || lower.contains("ram")) {
            return "UNSUPPORTED: $msg"
        }
        return "INTERNAL_ERROR: $msg"
    }

    private fun copyUriToFile(context: Context, uri: Uri, destFile: File) {
        context.contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(destFile).use { output ->
                input.copyTo(output)
            }
        } ?: throw IllegalStateException("unable to open scanned image URI")
    }

    private fun readSizeAndThumb(file: File): Triple<Int, Int, String> {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, bounds)
        val rawW = bounds.outWidth.coerceAtLeast(1)
        val rawH = bounds.outHeight.coerceAtLeast(1)
        val exifDegrees = readExifDegrees(file)
        val displayW = if (exifDegrees == 90 || exifDegrees == 270) rawH else rawW
        val displayH = if (exifDegrees == 90 || exifDegrees == 270) rawW else rawH

        val maxSide = max(rawW, rawH)
        var sampleSize = 1
        while (maxSide / (sampleSize * 2) >= THUMB_MAX_PX) {
            sampleSize *= 2
        }
        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        val decoded = BitmapFactory.decodeFile(file.absolutePath, decodeOpts)
            ?: return Triple(displayW, displayH, "")
        val oriented = if (exifDegrees != 0) {
            val matrix = Matrix().apply { postRotate(exifDegrees.toFloat()) }
            val rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
            if (rotated !== decoded) decoded.recycle()
            rotated
        } else {
            decoded
        }
        val longest = max(oriented.width, oriented.height)
        val scaled = if (longest > THUMB_MAX_PX) {
            val ratio = THUMB_MAX_PX.toFloat() / longest.toFloat()
            val tw = (oriented.width * ratio).roundToInt().coerceAtLeast(1)
            val th = (oriented.height * ratio).roundToInt().coerceAtLeast(1)
            val resized = Bitmap.createScaledBitmap(oriented, tw, th, true)
            if (resized !== oriented) oriented.recycle()
            resized
        } else {
            oriented
        }
        val baos = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, THUMB_JPEG_QUALITY, baos)
        scaled.recycle()
        val thumbBase64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
        return Triple(displayW, displayH, thumbBase64)
    }

    private fun readExifDegrees(file: File): Int {
        return try {
            val exif = ExifInterface(file.absolutePath)
            when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90
                ExifInterface.ORIENTATION_ROTATE_180 -> 180
                ExifInterface.ORIENTATION_ROTATE_270 -> 270
                else -> 0
            }
        } catch (_: Exception) {
            0
        }
    }
}
