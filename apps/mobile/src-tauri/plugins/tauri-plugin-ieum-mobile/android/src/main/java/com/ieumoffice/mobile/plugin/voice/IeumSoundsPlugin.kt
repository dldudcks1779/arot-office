package com.ieumoffice.mobile.plugin.voice

import android.app.Activity
import android.content.ComponentName
import android.content.pm.PackageManager
import android.net.Uri
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

@InvokeArg
class CopyArgs {
    lateinit var uri: String
    lateinit var to: String

    /** Bytes that are left free. */
    var spare: Long = 0
}

@InvokeArg
class FolderArgs {
    lateinit var folder: String
}

@InvokeArg
class PlayArgs {
    lateinit var data: String

    /** JSON text (`Stretch` in `voice/src/sounds.rs`). */
    lateinit var what: String
    lateinit var to: String
}

/**
 * Sound files from elsewhere, for the app's Rust (`src/sounds.rs`), which names the places. Answers
 * are JSON in `text`: `ok`, or `why` with the word that says what went wrong.
 */
@TauriPlugin
class IeumSoundsPlugin(activity: Activity) : Plugin(activity) {
    private val app = activity.applicationContext
    private val link = SoundsLink(app)

    // Opening a file takes minutes and must not hold up the player, or the one after it.
    private val work = Executors.newCachedThreadPool()
    private val playing = Executors.newSingleThreadExecutor()

    /** What is being copied, by where it goes. */
    private val copies = ConcurrentHashMap<String, SoundCopy>()

    /** Whether this build has voice notes. */
    private val available: Boolean by lazy {
        try {
            app.packageManager.getServiceInfo(ComponentName(app, VoiceSoundsService::class.java), 0)
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
    }

    private fun say(invoke: Invoke, text: String) = invoke.resolve(JSObject().put("text", text))

    private fun answer(invoke: Invoke, question: (IVoiceSounds) -> String) {
        val asked = System.currentTimeMillis()
        val text = try {
            link.ask(question)
        } catch (e: NoAnswer) {
            """{"why":"${if (e.ended) whyEnded(asked) else "failed"}"}"""
        }
        say(invoke, text)
    }

    /**
     * The process ended over the question. When it broke inside, the file broke it. The system may
     * also have wanted its memory, or ended it for something else; neither says anything about the
     * file. Before Android 11 the system does not tell, and the file is taken for the cause, as it
     * mostly is.
     */
    private fun whyEnded(asked: Long): String =
        when (ProcessEnds.why(app, HEARING, asked, WAIT_MS)) {
            ProcessEnds.Why.MEMORY -> "memory"
            ProcessEnds.Why.OTHER -> "failed"
            ProcessEnds.Why.CRASH, ProcessEnds.Why.UNKNOWN -> "damaged"
        }

    @Command
    fun ready(invoke: Invoke) {
        if (available) invoke.resolve() else invoke.reject("not-available")
    }

    @Command
    fun copy(invoke: Invoke) {
        val args = invoke.parseArgs(CopyArgs::class.java)
        val to = File(args.to)
        if (!to.canonicalPath.startsWith(app.cacheDir.canonicalPath + File.separator)) {
            return say(invoke, """{"why":"failed"}""")
        }
        val copy = SoundCopy()
        copies[args.to] = copy
        work.execute {
            val text = copy.run(app.contentResolver, Uri.parse(args.uri), to, args.spare)
            copies.remove(args.to, copy)
            say(invoke, text)
        }
    }

    @Command
    fun stopCopy(invoke: Invoke) {
        copies[invoke.parseArgs(CopyArgs::class.java).to]?.stop()
        invoke.resolve()
    }

    @Command
    fun prepare(invoke: Invoke) {
        val folder = invoke.parseArgs(FolderArgs::class.java).folder
        work.execute { answer(invoke) { it.prepare(folder) } }
    }

    @Command
    fun play(invoke: Invoke) {
        val args = invoke.parseArgs(PlayArgs::class.java)
        playing.execute { answer(invoke) { it.play(args.data, args.what, args.to) } }
    }

    @Command
    fun progress(invoke: Invoke) {
        work.execute { say(invoke, link.askAlongside { it.progress() } ?: """{"done":0,"whole":0}""") }
    }

    /** Waits for the process when it is only just coming: the wish must not be lost. */
    @Command
    fun stop(invoke: Invoke) {
        val folder = invoke.parseArgs(FolderArgs::class.java).folder
        work.execute {
            try {
                link.ask { it.stop(folder) }
            } catch (_: NoAnswer) {
                // Then nothing is being read.
            }
            invoke.resolve()
        }
    }

    private companion object {
        /** Where sound files are opened (`VoiceSoundsService`). */
        const val HEARING = ":hearing"

        /** The system notes down an end a moment after it. */
        const val WAIT_MS = 2_000L
    }
}
