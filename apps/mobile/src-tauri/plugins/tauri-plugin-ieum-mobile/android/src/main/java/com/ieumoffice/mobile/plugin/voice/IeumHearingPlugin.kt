package com.ieumoffice.mobile.plugin.voice

import android.app.Activity
import android.app.ActivityManager
import android.content.ComponentName
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

@InvokeArg
class HearArgs {
    /** The job as JSON text (`hear/src/job.rs`), or null to fetch the models only. */
    var job: String? = null

    /** Null: fetch nothing. */
    var wifiOnly: Boolean? = null
    var language: String? = null
}

@InvokeArg
class StopHearingArgs {
    var session: String? = null
}

/** Writing notes down, for the web side (`src/transcribe.rs`). */
@TauriPlugin(
    permissions = [
        Permission(strings = ["android.permission.POST_NOTIFICATIONS"], alias = "notifications"),
    ],
)
class IeumHearingPlugin(activity: Activity) : Plugin(activity) {
    private val app = activity.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private val files = Executors.newSingleThreadExecutor()
    private var webView: WebView? = null
    private val link = HearLink(app, ::announce)

    /** Whether this build has voice notes, and this phone the processor and the memory for it. */
    private val available: Boolean by lazy {
        try {
            app.packageManager.getServiceInfo(ComponentName(app, VoiceHearService::class.java), 0)
            val memory = ActivityManager.MemoryInfo()
            app.getSystemService(ActivityManager::class.java)?.getMemoryInfo(memory)
            val can = memory.totalMem >= LEAST_MEMORY && HearCore.canHear()
            if (can) HearCore.open(File(app.dataDir, "voice").path)
            can
        } catch (_: android.content.pm.PackageManager.NameNotFoundException) {
            false
        } catch (_: LinkageError) {
            // Not built for 32 bits.
            false
        }
    }

    override fun load(webView: WebView) {
        super.load(webView)
        this.webView = webView
        if (available) link.connect()
    }

    override fun onDestroy(activity: AppCompatActivity) {
        super.onDestroy(activity)
        webView = null
    }

    /** Says only that there is something new; the web side asks for it. */
    private fun announce() {
        main.post {
            try {
                webView?.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('ieum:voice-hearing'));", null,
                )
            } catch (_: RuntimeException) {
                // The web view is going away. The next page asks by itself.
            }
        }
    }

    @Command
    fun state(invoke: Invoke) {
        if (!available) return invoke.resolve(JSObject().put("available", false))
        main.post {
            val now = link.report() ?: JSONObject(HearCore.now())
            val answer = JSObject(now.toString())
            answer.put("available", true)
            answer.put("ended", JSArray(link.takeEnds()))
            invoke.resolve(answer)
        }
    }

    /** Asks once for notifications; writing down works without them. */
    @Command
    fun hear(invoke: Invoke) {
        if (!available) return invoke.reject("not-available")
        val ask = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            getPermissionState("notifications") == PermissionState.PROMPT
        if (ask) requestPermissionForAlias("notifications", invoke, "asked") else asked(invoke)
    }

    @PermissionCallback
    fun asked(invoke: Invoke) {
        val args = invoke.parseArgs(HearArgs::class.java)
        main.post {
            link.begin(args.job, args.wifiOnly, args.language) { refusal ->
                if (refusal == null) invoke.resolve() else invoke.reject(refusal)
            }
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        val session = invoke.parseArgs(StopHearingArgs::class.java).session.orEmpty()
        main.post {
            link.stop(session)
            invoke.resolve()
        }
    }

    @Command
    fun removeModels(invoke: Invoke) {
        if (!available) return invoke.reject("not-available")
        files.execute {
            if (link.removeModels() ?: HearCore.removeModels()) invoke.resolve()
            else invoke.reject("disk")
        }
    }

    private companion object {
        /** A phone sold with 4 GB shows a good part less, because its system keeps some. */
        const val LEAST_MEMORY = 3_500_000_000L
    }
}
