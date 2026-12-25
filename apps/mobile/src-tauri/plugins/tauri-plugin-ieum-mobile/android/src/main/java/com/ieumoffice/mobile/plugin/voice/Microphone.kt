package com.ieumoffice.mobile.plugin.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.AudioRouting
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Process
import android.os.SystemClock
import org.json.JSONObject

/**
 * One opened microphone with a thread of its own, which only reads and hands on. What to do with
 * the sound, with a failure or with silence is decided by the core.
 */
internal class Microphone(
    private val context: Context,
    private val texts: Context,
    /** The number the core gave this stream. */
    val number: Long,
    private val device: String?,
    /** Streams that must let go of the microphone before this one asks for it. */
    private val before: List<Microphone>,
    private val handler: Handler,
    private val sound: (Microphone, ShortArray, Int, Int, Long) -> Unit,
    private val tell: (JSONObject) -> Unit,
    private val attentionChanged: () -> Unit,
) : Thread("voice-microphone-$number") {
    @Volatile private var closing = false
    @Volatile private var record: AudioRecord? = null

    private val routing = AudioRouting.OnRoutingChangedListener { tellOpened() }

    /** Lets the thread end. Never waits. */
    fun close() {
        closing = true
        try {
            // Wakes a read that is waiting.
            record?.stop()
        } catch (_: IllegalStateException) {
            // It had not started yet, or is gone.
        }
    }

    /**
     * Whether the system gives this stream zeros because a call or another app has the microphone.
     * Null while that is not known.
     */
    fun silenced(): Boolean? {
        val record = record ?: return null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            return try {
                record.activeRecordingConfiguration?.isClientSilenced
            } catch (_: IllegalStateException) {
                null
            }
        }
        // Before Android 10 there is no word about it, only whether there is a phone call.
        return context.getSystemService(AudioManager::class.java)?.mode == AudioManager.MODE_IN_CALL
    }

    override fun run() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        for (other in before) other.join(LET_GO_MS)
        if (closing) return
        val allowed = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO)
        if (allowed != PackageManager.PERMISSION_GRANTED) return failed("not-allowed")
        val preferred = device?.let { Microphones.find(context, it) }
        // Android would quietly take another one; which one comes next is for the core to say.
        if (device != null && preferred == null) return failed("failed")
        val opened = open() ?: return failed("failed")
        try {
            record = opened
            opened.setPreferredDevice(preferred)
            opened.startRecording()
            if (opened.recordingState != AudioRecord.RECORDSTATE_RECORDING) return failed("failed")
            opened.addOnRoutingChangedListener(routing, handler)
            watchAttention(opened)
            tellOpened()
            attentionChanged()
            read(opened)
            if (!closing) tell(about("lost"))
        } catch (_: RuntimeException) {
            failed("failed")
        } finally {
            record = null
            opened.removeOnRoutingChangedListener(routing)
            opened.release()
        }
    }

    private fun open(): AudioRecord? {
        for (rate in RATES) {
            val least = AudioRecord.getMinBufferSize(rate, CHANNELS, ENCODING)
            if (least <= 0) continue
            // The large one rides out a stall of this process; some devices refuse it.
            for (bytes in intArrayOf(maxOf(least * 2, rate * 2 * BUFFER_SECONDS), least * 2)) {
                return build(rate, bytes) ?: continue
            }
        }
        return null
    }

    private fun build(rate: Int, bytes: Int): AudioRecord? {
        val format = AudioFormat.Builder()
            .setSampleRate(rate)
            .setChannelMask(CHANNELS)
            .setEncoding(ENCODING)
            .build()
        return try {
            val builder = AudioRecord.Builder()
                .setAudioSource(MediaRecorder.AudioSource.MIC)
                .setAudioFormat(format)
                .setBufferSizeInBytes(bytes)
            // Otherwise any app that opens a microphone on screen would silence this one.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) builder.setPrivacySensitive(true)
            val record = builder.build()
            if (record.state == AudioRecord.STATE_INITIALIZED) record
            else null.also { record.release() }
        } catch (_: RuntimeException) {
            // UnsupportedOperationException, SecurityException, IllegalArgumentException
            null
        }
    }

    private fun watchAttention(record: AudioRecord) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        record.registerAudioRecordingCallback(
            { handler.post(it) },
            object : AudioManager.AudioRecordingCallback() {
                override fun onRecordingConfigChanged(
                    configs: MutableList<AudioRecordingConfiguration>?,
                ) = attentionChanged()
            },
        )
    }

    private fun read(record: AudioRecord) {
        val rate = record.sampleRate
        val test = TestSound.open(context, rate)
        val piece = ShortArray(rate / PIECES_A_SECOND)
        var stamp = 0.0
        while (!closing) {
            val asked = SystemClock.elapsedRealtime()
            val count = record.read(piece, 0, piece.size, AudioRecord.READ_BLOCKING)
            val now = SystemClock.elapsedRealtime()
            if (count <= 0) return
            // A read that had to wait has just got its last sample. One that did not is behind, and
            // its sound follows the piece before it; sound that was lost shows when it catches up.
            val follows = stamp + count * 1000.0 / rate
            val waited = now - asked >= WAITED_MS
            stamp = if (waited || stamp == 0.0) now.toDouble() else minOf(now.toDouble(), follows)
            test?.replace(piece, count, stamp.toLong(), silenced() == true)
            sound(this, piece, count, rate, stamp.toLong())
        }
    }

    private fun about(type: String) = JSONObject().put("type", type).put("number", number)

    private fun failed(why: String) {
        if (!closing) tell(about("open-failed").put("why", why))
    }

    private fun tellOpened() {
        val routed = try {
            record?.routedDevice
        } catch (_: RuntimeException) {
            null
        }
        val known = routed ?: device?.let { Microphones.find(context, it) } ?: return
        if (!closing) tell(about("opened").put("device", Microphones.describe(known, texts)))
    }

    private companion object {
        const val CHANNELS = AudioFormat.CHANNEL_IN_MONO
        const val ENCODING = AudioFormat.ENCODING_PCM_16BIT
        const val PIECES_A_SECOND = 25
        const val BUFFER_SECONDS = 4
        const val WAITED_MS = 5L
        const val LET_GO_MS = 1_000L

        /** 44.1 kHz is the one rate every device has. */
        val RATES = intArrayOf(48_000, 44_100, 16_000)
    }
}
