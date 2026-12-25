package com.ieumoffice.mobile.plugin.voice

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.system.OsConstants

/**
 * Why a process of this app ended, as the system noted it down. A sound file that breaks the
 * decoder ends the process the same way as the system that wants its memory back, and the person is
 * told something else for each.
 */
internal object ProcessEnds {
    enum class Why {
        /** The system wanted the memory. */
        MEMORY,

        /** It broke inside: what it was reading is the likely cause. */
        CRASH,

        /** Something outside ended it. */
        OTHER,

        /** The system does not say (before Android 11), or has not yet. */
        UNKNOWN,
    }

    /**
     * The end of the process named [process] (`:hearing`) since [sinceMs] (wall clock). Waits up to
     * [waitMs] for the system to note it down. Not for the main thread when it waits.
     */
    fun why(context: Context, process: String, sinceMs: Long, waitMs: Long = 0): Why {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return Why.UNKNOWN
        val manager = context.getSystemService(ActivityManager::class.java) ?: return Why.UNKNOWN
        val name = context.packageName + process
        val until = SystemClock.elapsedRealtime() + waitMs
        while (true) {
            val ends = try {
                manager.getHistoricalProcessExitReasons(context.packageName, 0, LOOKED_AT)
            } catch (_: Exception) {
                emptyList()
            }
            val end = ends.firstOrNull { it.processName == name && it.timestamp >= sinceMs - SLACK_MS }
            if (end != null) return of(end.reason, end.status)
            if (SystemClock.elapsedRealtime() >= until) return Why.UNKNOWN
            SystemClock.sleep(BETWEEN_MS)
        }
    }

    /** [reason] and [status] as `ApplicationExitInfo` gives them. */
    fun of(reason: Int, status: Int): Why = when (reason) {
        ApplicationExitInfo.REASON_LOW_MEMORY,
        ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE,
        -> Why.MEMORY
        ApplicationExitInfo.REASON_CRASH,
        ApplicationExitInfo.REASON_CRASH_NATIVE,
        -> Why.CRASH
        // A kill from outside sends SIGKILL; what breaks inside raises another signal.
        ApplicationExitInfo.REASON_SIGNALED -> if (status == OsConstants.SIGKILL) Why.OTHER else Why.CRASH
        else -> Why.OTHER
    }

    private const val LOOKED_AT = 8
    private const val BETWEEN_MS = 100L

    /** The clock of the system and this process's may differ a little. */
    private const val SLACK_MS = 1_000L
}
