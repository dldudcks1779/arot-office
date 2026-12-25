package com.ieumoffice.mobile.plugin.voice

import android.content.Context

/** Debug builds can put a known sound in the microphone's place. This build cannot. */
internal class TestSound private constructor() {
    @Suppress("UNUSED_PARAMETER")
    fun replace(piece: ShortArray, count: Int, endMs: Long, silenced: Boolean) = Unit

    companion object {
        @Suppress("UNUSED_PARAMETER")
        fun open(context: Context, rate: Int): TestSound? = null
    }
}
