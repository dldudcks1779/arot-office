package com.ieumoffice.mobile.plugin

import android.content.Context

/**
 * Capture settings state for [BookCameraActivity] (spec section 5.2).
 *
 * All settings except [flash] are persisted across sessions in app-private
 * SharedPreferences (excluded from cloud backup and device transfer by the
 * app's Android backup rules). [flash] always starts off.
 */
internal data class BookCameraSettingsState(
    val layout: String = LAYOUT_SPREAD,
    val captureMode: String = MODE_PAGE_TURN,
    val intervalSec: Int = DEFAULT_INTERVAL_SEC,
    val fingerRemoval: Boolean = true,
    val spreadOrder: String = ORDER_LEFT_FIRST,
    val flash: Boolean = false,
) {
    companion object {
        const val LAYOUT_SINGLE = "single"
        const val LAYOUT_SPREAD = "spread"
        const val LAYOUT_AUTO = "auto"

        const val MODE_PAGE_TURN = "page-turn"
        const val MODE_INTERVAL = "interval"
        const val MODE_MANUAL = "manual"

        const val ORDER_LEFT_FIRST = "left-first"
        const val ORDER_RIGHT_FIRST = "right-first"

        const val DEFAULT_INTERVAL_SEC = 5
        val INTERVAL_OPTIONS: IntArray = intArrayOf(3, 5, 7, 10)

        fun normalizeLayout(raw: String?): String = when (raw) {
            LAYOUT_SINGLE, LAYOUT_SPREAD, LAYOUT_AUTO -> raw
            else -> LAYOUT_SPREAD
        }

        fun normalizeCaptureMode(raw: String?): String = when (raw) {
            MODE_PAGE_TURN, MODE_INTERVAL, MODE_MANUAL -> raw
            else -> MODE_PAGE_TURN
        }

        fun normalizeIntervalSec(raw: Int): Int =
            if (INTERVAL_OPTIONS.contains(raw)) raw else DEFAULT_INTERVAL_SEC

        fun normalizeSpreadOrder(raw: String?): String = when (raw) {
            ORDER_LEFT_FIRST, ORDER_RIGHT_FIRST -> raw
            else -> ORDER_LEFT_FIRST
        }
    }
}

/**
 * Persistence helper for book camera capture settings (spec section 5.2).
 */
internal object BookCameraPrefs {
    private const val PREFS_NAME = "ieum_book_camera_prefs"
    private const val KEY_LAYOUT = "layout"
    private const val KEY_CAPTURE_MODE = "capture_mode"
    private const val KEY_INTERVAL_SEC = "interval_sec"
    private const val KEY_FINGER_REMOVAL = "finger_removal"
    private const val KEY_SPREAD_ORDER = "spread_order"

    fun load(context: Context, fallback: BookCameraSettingsState): BookCameraSettingsState {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val layout = if (prefs.contains(KEY_LAYOUT)) {
            BookCameraSettingsState.normalizeLayout(prefs.getString(KEY_LAYOUT, fallback.layout))
        } else {
            BookCameraSettingsState.normalizeLayout(fallback.layout)
        }
        val captureMode = if (prefs.contains(KEY_CAPTURE_MODE)) {
            BookCameraSettingsState.normalizeCaptureMode(
                prefs.getString(KEY_CAPTURE_MODE, fallback.captureMode),
            )
        } else {
            BookCameraSettingsState.normalizeCaptureMode(fallback.captureMode)
        }
        val intervalSec = if (prefs.contains(KEY_INTERVAL_SEC)) {
            BookCameraSettingsState.normalizeIntervalSec(
                prefs.getInt(KEY_INTERVAL_SEC, fallback.intervalSec),
            )
        } else {
            BookCameraSettingsState.normalizeIntervalSec(fallback.intervalSec)
        }
        val fingerRemoval = if (prefs.contains(KEY_FINGER_REMOVAL)) {
            prefs.getBoolean(KEY_FINGER_REMOVAL, fallback.fingerRemoval)
        } else {
            fallback.fingerRemoval
        }
        val spreadOrder = if (prefs.contains(KEY_SPREAD_ORDER)) {
            BookCameraSettingsState.normalizeSpreadOrder(
                prefs.getString(KEY_SPREAD_ORDER, fallback.spreadOrder),
            )
        } else {
            BookCameraSettingsState.normalizeSpreadOrder(fallback.spreadOrder)
        }
        // Flash is intentionally never persisted (spec section 5.2).
        return BookCameraSettingsState(
            layout = layout,
            captureMode = captureMode,
            intervalSec = intervalSec,
            fingerRemoval = fingerRemoval,
            spreadOrder = spreadOrder,
            flash = false,
        )
    }

    fun save(context: Context, state: BookCameraSettingsState) {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_LAYOUT, BookCameraSettingsState.normalizeLayout(state.layout))
            .putString(KEY_CAPTURE_MODE, BookCameraSettingsState.normalizeCaptureMode(state.captureMode))
            .putInt(KEY_INTERVAL_SEC, BookCameraSettingsState.normalizeIntervalSec(state.intervalSec))
            .putBoolean(KEY_FINGER_REMOVAL, state.fingerRemoval)
            .putString(KEY_SPREAD_ORDER, BookCameraSettingsState.normalizeSpreadOrder(state.spreadOrder))
            .apply()
    }
}
