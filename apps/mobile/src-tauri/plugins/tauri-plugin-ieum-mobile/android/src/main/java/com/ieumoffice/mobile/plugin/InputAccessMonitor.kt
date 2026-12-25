package com.ieumoffice.mobile.plugin

import android.content.Context
import android.hardware.input.InputManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.InputDevice
import android.view.accessibility.AccessibilityManager
import android.webkit.WebView

/**
 * Reads whether a screen reader is on and an external keyboard is attached, and tells the WebView
 * when either may have changed. Needs no permission and keeps no answer: the event carries no
 * data and the web side reads again. Listener registration and the event run on the main thread.
 */
internal class InputAccessMonitor(context: Context) {
    private val main = Handler(Looper.getMainLooper())
    private val accessibility: AccessibilityManager? =
        context.getSystemService(AccessibilityManager::class.java)
    private val inputs: InputManager? = context.getSystemService(InputManager::class.java)

    // Touched on the main thread only.
    private var webView: WebView? = null
    private var listening = false

    private val dispatch = Runnable { dispatchEvent() }

    private val accessibilityListener =
        AccessibilityManager.AccessibilityStateChangeListener { announce() }
    private val touchExplorationListener =
        AccessibilityManager.TouchExplorationStateChangeListener { announce() }
    private val deviceListener = object : InputManager.InputDeviceListener {
        override fun onInputDeviceAdded(deviceId: Int) {
            announce()
        }

        override fun onInputDeviceRemoved(deviceId: Int) {
            announce()
        }

        override fun onInputDeviceChanged(deviceId: Int) {
            announce()
        }
    }

    /** Starts listening, or only moves to another WebView when already listening. */
    fun start(target: WebView) {
        // Always posted, like stop(), so the two keep the order they were called in.
        main.post {
            webView = target
            if (!listening) {
                listening = true
                accessibility?.addAccessibilityStateChangeListener(accessibilityListener)
                accessibility?.addTouchExplorationStateChangeListener(touchExplorationListener)
                inputs?.registerInputDeviceListener(deviceListener, main)
            }
        }
    }

    fun stop() {
        main.post {
            main.removeCallbacks(dispatch)
            webView = null
            if (listening) {
                listening = false
                accessibility?.removeAccessibilityStateChangeListener(accessibilityListener)
                accessibility?.removeTouchExplorationStateChangeListener(touchExplorationListener)
                inputs?.unregisterInputDeviceListener(deviceListener)
            }
        }
    }

    /** One keyboard can show up as several devices at once; a short wait makes that one event. */
    fun announce() {
        main.removeCallbacks(dispatch)
        main.postDelayed(dispatch, ANNOUNCE_DELAY_MS)
    }

    private fun dispatchEvent() {
        try {
            webView?.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('ieum:input-access'));",
                null
            )
        } catch (_: RuntimeException) {
            // The WebView is going away; the next page reads on its own.
        }
    }

    /** TalkBack and other screen readers explore by touch; null when it cannot be read. */
    fun screenReaderOn(): Boolean? {
        val manager = accessibility ?: return null
        return try {
            manager.isEnabled && manager.isTouchExplorationEnabled
        } catch (_: RuntimeException) {
            null
        }
    }

    /**
     * Counts attached devices only; Configuration.keyboard is never consulted. Before API 29 the
     * public API cannot tell an external keyboard from a built-in one, so finding any is unknown.
     */
    fun externalKeyboardAttached(): Boolean? {
        try {
            var found = false
            for (id in InputDevice.getDeviceIds()) {
                // A device can leave between the two calls.
                val device = InputDevice.getDevice(id) ?: continue
                if (!isLetterKeyboard(device)) continue
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                    found = true
                } else if (device.isExternal) {
                    return true
                }
            }
            return if (found) null else false
        } catch (_: RuntimeException) {
            return null
        }
    }

    /** A real, switched-on keyboard with letters; power buttons and headset keys have none. */
    private fun isLetterKeyboard(device: InputDevice): Boolean {
        if (device.isVirtual) return false
        // API 26 has no isEnabled.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1 && !device.isEnabled) return false
        return device.supportsSource(InputDevice.SOURCE_KEYBOARD) &&
            device.keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC
    }

    private companion object {
        const val ANNOUNCE_DELAY_MS = 100L
    }
}
