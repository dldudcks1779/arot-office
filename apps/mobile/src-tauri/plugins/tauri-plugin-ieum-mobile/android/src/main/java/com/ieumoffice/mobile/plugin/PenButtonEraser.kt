package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.KeyboardShortcutGroup
import android.view.Menu
import android.view.MotionEvent
import android.view.Window
import android.webkit.WebView

/**
 * Makes a pen with its side button held write as a plain pen and tells the page it erases.
 *
 * The system WebView turns a stylus touch with its side button held into a context menu and
 * sends no pointer events at all (Galaxy Tab S7+, Android 13, WebView 159), so the page cannot
 * read the button. This sits in front of the activity's window callback, before any view:
 * - stylus or eraser-end events report the held state to the page as the window event
 *   `ieum:pen-eraser` (`detail.active`), with `window.__ieumPenEraser` for late readers;
 * - a stylus event carrying side-button bits goes on as a copy without them, so the WebView
 *   sends ordinary pen pointer events;
 * - finger, mouse and button-less pen events pass through untouched.
 * Hover counts too: holding the button over the screen turns the state on before the pen lands.
 * Runs on the main thread only (input dispatch); nothing is stored or sent off the device.
 */
internal class PenButtonEraser private constructor(
    private val inner: Window.Callback,
) : Window.Callback by inner {
    private val main = Handler(Looper.getMainLooper())

    // Main thread only.
    private var webView: WebView? = null
    private var erasing = false

    private val clear = Runnable { report(false) }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        val tool = stylusTool(event) ?: return inner.dispatchTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_CANCEL) {
            clearSoon()
        } else {
            // On lift the button may still be held; the hover that follows keeps the state.
            setErasing(erases(event, tool))
        }
        return dispatchWithoutButtons(event, event.action) { inner.dispatchTouchEvent(it) }
    }

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
        val tool = stylusTool(event) ?: return inner.dispatchGenericMotionEvent(event)
        when (val action = event.actionMasked) {
            MotionEvent.ACTION_HOVER_ENTER, MotionEvent.ACTION_HOVER_MOVE ->
                setErasing(erases(event, tool))
            // Also sent just before the pen lands; the wait keeps the state from blinking off.
            MotionEvent.ACTION_HOVER_EXIT -> clearSoon()
            MotionEvent.ACTION_BUTTON_PRESS, MotionEvent.ACTION_BUTTON_RELEASE ->
                if (event.actionButton and STYLUS_BUTTONS != 0) {
                    setErasing(erases(event, tool))
                    // The WebView never sees the side button, so it gets no press either.
                    return true
                }
            in LEGACY_PEN_DOWN..LEGACY_PEN_CANCEL -> {
                // Older Samsung pens report a touch with the button held under their own action
                // codes (down, up, move, cancel in order), which the WebView does not read.
                if (action == LEGACY_PEN_CANCEL) clearSoon() else setErasing(true)
                val touchAction = action - LEGACY_PEN_DOWN
                return dispatchWithoutButtons(event, touchAction, force = true) {
                    inner.dispatchTouchEvent(it)
                }
            }
        }
        return dispatchWithoutButtons(event, event.action) { inner.dispatchGenericMotionEvent(it) }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        // A dialog or another app took the input: the button can be let go unseen.
        if (!hasFocus) {
            main.removeCallbacks(clear)
            report(false)
        }
        inner.onWindowFocusChanged(hasFocus)
    }

    // Interface delegation skips Java default methods; the activity overrides these two.
    override fun onPointerCaptureChanged(hasCapture: Boolean) {
        inner.onPointerCaptureChanged(hasCapture)
    }

    override fun onProvideKeyboardShortcuts(
        data: MutableList<KeyboardShortcutGroup>?,
        menu: Menu?,
        deviceId: Int,
    ) {
        inner.onProvideKeyboardShortcuts(data, menu, deviceId)
    }

    private fun setErasing(on: Boolean) {
        main.removeCallbacks(clear)
        report(on)
    }

    private fun clearSoon() {
        main.removeCallbacks(clear)
        main.postDelayed(clear, CLEAR_DELAY_MS)
    }

    private fun report(on: Boolean) {
        if (on == erasing) return
        erasing = on
        val flag = if (on) "true" else "false"
        try {
            webView?.evaluateJavascript(
                "window.__ieumPenEraser=$flag;" +
                    "window.dispatchEvent(new CustomEvent('ieum:pen-eraser',{detail:{active:$flag}}));",
                null
            )
        } catch (_: RuntimeException) {
            // The WebView is going away; the next page starts with the button up.
        }
    }

    /**
     * Sends [event] on through [send]; when it carries side-button bits (or [force]), sends a
     * copy without them and with [action] in place of its own.
     */
    private inline fun dispatchWithoutButtons(
        event: MotionEvent,
        action: Int,
        force: Boolean = false,
        send: (MotionEvent) -> Boolean,
    ): Boolean {
        if (!force && event.buttonState and STYLUS_BUTTONS == 0) return send(event)
        val copy = withoutButtons(event, action)
        try {
            return send(copy)
        } finally {
            copy.recycle()
        }
    }

    internal companion object {
        /** Side buttons as Android reports them; older devices use the secondary mouse button. */
        private const val STYLUS_BUTTONS = MotionEvent.BUTTON_STYLUS_PRIMARY or
            MotionEvent.BUTTON_STYLUS_SECONDARY or
            MotionEvent.BUTTON_SECONDARY

        private const val LEGACY_PEN_DOWN = 211
        private const val LEGACY_PEN_CANCEL = 214

        /** Longer than the gap between a hover exit and the touch-down that follows it. */
        private const val CLEAR_DELAY_MS = 120L

        /**
         * Puts the eraser in front of [activity]'s window callback once, and points it at
         * [webView]. Call on the main thread.
         */
        fun install(activity: Activity, webView: WebView) {
            val window = activity.window ?: return
            val current = window.callback ?: return
            val eraser = current as? PenButtonEraser
                ?: PenButtonEraser(current).also { window.callback = it }
            eraser.webView = webView
        }

        /** The tool of the first pen pointer (stylus or eraser end), or null for any other event. */
        private fun stylusTool(event: MotionEvent): Int? {
            for (i in 0 until event.pointerCount) {
                val tool = event.getToolType(i)
                if (tool == MotionEvent.TOOL_TYPE_STYLUS || tool == MotionEvent.TOOL_TYPE_ERASER) {
                    return tool
                }
            }
            return null
        }

        private fun erases(event: MotionEvent, tool: Int): Boolean =
            tool == MotionEvent.TOOL_TYPE_ERASER || event.buttonState and STYLUS_BUTTONS != 0

        /**
         * A copy of [event] with no buttons and [action], keeping every batched sample and the
         * other axes (pressure, tilt, orientation). The window offset is kept: the copy is built
         * in screen space and moved back, so it reports the same window and screen positions.
         */
        private fun withoutButtons(event: MotionEvent, action: Int): MotionEvent {
            val count = event.pointerCount
            val properties = Array(count) { i ->
                MotionEvent.PointerProperties().also { event.getPointerProperties(i, it) }
            }
            val shiftX = event.rawX - event.x
            val shiftY = event.rawY - event.y
            // pos < 0 reads the current sample, otherwise that batched (history) sample.
            fun coordsAt(pos: Int): Array<MotionEvent.PointerCoords> = Array(count) { i ->
                MotionEvent.PointerCoords().also { c ->
                    if (pos < 0) event.getPointerCoords(i, c) else event.getHistoricalPointerCoords(i, pos, c)
                    c.x += shiftX
                    c.y += shiftY
                }
            }
            val history = event.historySize
            val copy = MotionEvent.obtain(
                event.downTime,
                if (history > 0) event.getHistoricalEventTime(0) else event.eventTime,
                action,
                count,
                properties,
                coordsAt(if (history > 0) 0 else -1),
                event.metaState,
                0,
                event.xPrecision,
                event.yPrecision,
                event.deviceId,
                event.edgeFlags,
                event.source,
                event.flags
            )
            for (pos in 1 until history) {
                copy.addBatch(event.getHistoricalEventTime(pos), coordsAt(pos), event.metaState)
            }
            if (history > 0) copy.addBatch(event.eventTime, coordsAt(-1), event.metaState)
            copy.offsetLocation(-shiftX, -shiftY)
            return copy
        }
    }
}
