package com.ieumoffice.mobile.plugin.voice

/**
 * The recorder in Rust (`voice/src/android.rs`). It decides everything about a recording; this side
 * opens microphones and shows notifications. The library is small and separate, so that the
 * recorder's process loads nothing else of the app.
 */
internal object RecorderCore {
    init {
        System.loadLibrary("ieum_voice_mobile")
    }

    /**
     * Begins a recording in the folder, or goes on in it (`settings.resume`), and returns its
     * number. Throws [IllegalStateException] with a word: in-use, closed, locked, disk, damaged.
     */
    @JvmStatic
    external fun start(dir: String, settings: String): Long

    /** [bootMs] is when the last sample was captured, on `SystemClock.elapsedRealtime()`. */
    @JvmStatic
    external fun sound(
        id: Long,
        number: Long,
        pcm: ShortArray,
        count: Int,
        rate: Int,
        channels: Int,
        bootMs: Long,
    )

    @JvmStatic
    external fun event(id: Long, json: String): Boolean

    /** The next line to act on, "" when none came in time, null when there are no more. */
    @JvmStatic
    external fun next(id: Long, waitMs: Long): String?

    @JvmStatic
    external fun status(id: Long): String?

    @JvmStatic
    external fun forget(id: Long)

    /** Ends a folder nobody records into any more and returns its session.json. Throws like [start]. */
    @JvmStatic
    external fun recover(dir: String): String

    @JvmStatic
    external fun lowAtStart(): Long
}
