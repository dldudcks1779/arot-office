package com.ieumoffice.mobile.plugin.voice

/**
 * Opening sound files in Rust (`voice/src/sounds.rs`), which calls the system's decoders. Only
 * [VoiceSoundsService] uses it: a file made to do harm can end the process it is decoded in.
 */
internal object SoundsCore {
    init {
        System.loadLibrary("ieum_voice_mobile")
    }

    @JvmStatic
    external fun prepare(folder: String): String

    @JvmStatic
    external fun progress(): String

    @JvmStatic
    external fun stop(folder: String)

    @JvmStatic
    external fun play(data: String, what: String, to: String): String

    /** Lets go of the file that was played last. */
    @JvmStatic
    external fun close()
}
