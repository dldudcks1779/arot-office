package com.ieumoffice.mobile.plugin.voice

import android.content.Context
import android.os.Handler
import android.os.Looper
import kotlin.math.abs

/** How loud it is, for the start screen. Keeps nothing of the sound. */
internal class LevelMeter(private val context: Context, private val texts: () -> Context) {
    private var microphone: Microphone? = null

    @Volatile private var loudest = 0

    fun start(device: String?) {
        stop()
        microphone = Microphone(
            context = context,
            texts = texts(),
            number = 0,
            device = device ?: Microphones.best(context),
            before = emptyList(),
            handler = Handler(Looper.getMainLooper()),
            sound = { _, pcm, count, _, _ ->
                for (i in 0 until count) loudest = maxOf(loudest, abs(pcm[i].toInt()))
            },
            tell = {},
            attentionChanged = {},
        ).also(Microphone::start)
    }

    fun stop() {
        microphone?.close()
        microphone = null
        loudest = 0
    }

    /** The loudest since the last question, 0 to 1. Null while nothing is measured. */
    fun level(): Double? {
        if (microphone?.isAlive != true) return null
        return (loudest / 32_768.0).also { loudest = 0 }
    }
}
