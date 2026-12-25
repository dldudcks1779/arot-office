package com.ieumoffice.mobile.plugin

import android.content.Context
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.provider.Settings
import android.util.AttributeSet
import android.view.View
import androidx.core.content.ContextCompat
import androidx.core.graphics.ColorUtils

/**
 * Transparent overlay drawn above the CameraX preview to render real-time page
 * boundaries (1 or 2 quadrilaterals), the book spine line, and brief shutter flash
 * feedback using the app's design tokens.
 */
internal class BookCameraOverlayView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : View(context, attrs) {
    private val accentColor = ContextCompat.getColor(context, R.color.ieum_token_accent)
    private val flashColor = ContextCompat.getColor(context, R.color.ieum_token_surface)
    private val density = resources.displayMetrics.density

    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 2.5f * density
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        color = accentColor
    }

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = ColorUtils.setAlphaComponent(accentColor, 24)
    }

    private val spinePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 2f * density
        strokeCap = Paint.Cap.ROUND
        color = accentColor
        pathEffect = DashPathEffect(floatArrayOf(8f * density, 6f * density), 0f)
    }

    private val flashPaint = Paint().apply {
        style = Paint.Style.FILL
        color = ColorUtils.setAlphaComponent(flashColor, 90)
    }

    private val quadPath = Path()
    private val contentRect = RectF()

    private var pages: List<NormalizedQuad> = emptyList()
    private var spine: NormalizedSpine? = null
    private var isReady: Boolean = false
    private var previewWidth: Int = 0
    private var previewHeight: Int = 0
    private var rotationDeltaDegrees: Int = 0
    private var showFlash: Boolean = false

    private val clearFlashRunnable = Runnable {
        showFlash = false
        invalidate()
    }

    fun updateDetection(
        detectedPages: List<NormalizedQuad>,
        detectedSpine: NormalizedSpine?,
        ready: Boolean,
        frameWidth: Int,
        frameHeight: Int,
        rotationDeltaDegrees: Int = 0,
    ) {
        pages = detectedPages
        spine = detectedSpine
        isReady = ready
        if (frameWidth > 0 && frameHeight > 0) {
            previewWidth = frameWidth
            previewHeight = frameHeight
        }
        this.rotationDeltaDegrees = ((rotationDeltaDegrees % 360) + 360) % 360
        invalidate()
    }

    fun clearDetection() {
        pages = emptyList()
        spine = null
        isReady = false
        invalidate()
    }

    fun triggerCaptureFlash() {
        val animScale = try {
            Settings.Global.getFloat(
                context.contentResolver,
                Settings.Global.ANIMATOR_DURATION_SCALE,
                1f,
            )
        } catch (_: Exception) {
            1f
        }
        if (animScale == 0f) return
        removeCallbacks(clearFlashRunnable)
        showFlash = true
        invalidate()
        postDelayed(clearFlashRunnable, 120L)
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(clearFlashRunnable)
        super.onDetachedFromWindow()
    }

    private fun computeContentRect(): RectF {
        val vw = width.toFloat()
        val vh = height.toFloat()
        if (vw <= 0f || vh <= 0f) {
            contentRect.set(0f, 0f, 0f, 0f)
            return contentRect
        }
        val rotated = rotationDeltaDegrees == 90 || rotationDeltaDegrees == 270
        val fw = (if (rotated) previewHeight else previewWidth).toFloat()
        val fh = (if (rotated) previewWidth else previewHeight).toFloat()
        if (fw <= 0f || fh <= 0f) {
            contentRect.set(0f, 0f, vw, vh)
            return contentRect
        }
        // Matches PreviewView.ScaleType.FIT_CENTER so normalized [0..1] frame coordinates
        // align cleanly with the visible camera image.
        val viewAspect = vw / vh
        val frameAspect = fw / fh
        if (frameAspect > viewAspect) {
            val drawH = vw / frameAspect
            val top = (vh - drawH) * 0.5f
            contentRect.set(0f, top, vw, top + drawH)
        } else {
            val drawW = vh * frameAspect
            val left = (vw - drawW) * 0.5f
            contentRect.set(left, 0f, left + drawW, vh)
        }
        return contentRect
    }

    private fun mapNormalizedX(u: Float, v: Float, rect: RectF): Float {
        val rx = when (rotationDeltaDegrees) {
            90 -> 1f - v
            180 -> 1f - u
            270 -> v
            else -> u
        }
        return rect.left + rx * rect.width()
    }

    private fun mapNormalizedY(u: Float, v: Float, rect: RectF): Float {
        val ry = when (rotationDeltaDegrees) {
            90 -> u
            180 -> 1f - v
            270 -> 1f - u
            else -> v
        }
        return rect.top + ry * rect.height()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val rect = computeContentRect()
        if (rect.width() <= 0f || rect.height() <= 0f) return

        fillPaint.color = ColorUtils.setAlphaComponent(accentColor, if (isReady) 32 else 14)

        for (quad in pages) {
            val tlX = mapNormalizedX(quad.topLeft.x, quad.topLeft.y, rect)
            val tlY = mapNormalizedY(quad.topLeft.x, quad.topLeft.y, rect)
            val trX = mapNormalizedX(quad.topRight.x, quad.topRight.y, rect)
            val trY = mapNormalizedY(quad.topRight.x, quad.topRight.y, rect)
            val brX = mapNormalizedX(quad.bottomRight.x, quad.bottomRight.y, rect)
            val brY = mapNormalizedY(quad.bottomRight.x, quad.bottomRight.y, rect)
            val blX = mapNormalizedX(quad.bottomLeft.x, quad.bottomLeft.y, rect)
            val blY = mapNormalizedY(quad.bottomLeft.x, quad.bottomLeft.y, rect)

            quadPath.reset()
            quadPath.moveTo(tlX, tlY)
            quadPath.lineTo(trX, trY)
            quadPath.lineTo(brX, brY)
            quadPath.lineTo(blX, blY)
            quadPath.close()

            canvas.drawPath(quadPath, fillPaint)
            canvas.drawPath(quadPath, strokePaint)
        }

        val currentSpine = spine
        if (currentSpine != null) {
            val topU = currentSpine.topX.toFloat().coerceIn(0f, 1f)
            val bottomU = currentSpine.bottomX.toFloat().coerceIn(0f, 1f)
            val topV = if (pages.isNotEmpty()) {
                pages.minOf { minOf(it.topLeft.y, it.topRight.y) }
            } else {
                0f
            }
            val bottomV = if (pages.isNotEmpty()) {
                pages.maxOf { maxOf(it.bottomLeft.y, it.bottomRight.y) }
            } else {
                1f
            }
            val sx0 = mapNormalizedX(topU, topV, rect)
            val sy0 = mapNormalizedY(topU, topV, rect)
            val sx1 = mapNormalizedX(bottomU, bottomV, rect)
            val sy1 = mapNormalizedY(bottomU, bottomV, rect)
            canvas.drawLine(sx0, sy0, sx1, sy1, spinePaint)
        }

        if (showFlash) {
            canvas.drawRect(rect, flashPaint)
        }
    }
}
