package com.ieumoffice.mobile.plugin

import android.util.Log
import app.tauri.plugin.Invoke

/** Logcat tag of the document scan bridge. */
internal const val SCAN_LOG_TAG = "IeumScan"

/**
 * Rejects a scan command and writes the reason to logcat first. The web side turns most
 * rejections into one generic toast, so without this line a release build that fails on
 * someone's phone leaves nothing to read.
 */
internal fun Invoke.rejectLogged(message: String, cause: Throwable? = null) {
    if (message.startsWith("USER_CANCELLED")) Log.i(SCAN_LOG_TAG, message)
    else Log.w(SCAN_LOG_TAG, message, cause)
    reject(message)
}
