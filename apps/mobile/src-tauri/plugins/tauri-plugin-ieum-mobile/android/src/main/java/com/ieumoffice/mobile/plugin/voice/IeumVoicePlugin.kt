package com.ieumoffice.mobile.plugin.voice

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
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
import java.util.concurrent.Executors

@InvokeArg
class BeginRecordingArgs {
    var session: String = ""
    var microphone: String? = null
    var language: String? = null
    var resume: Boolean = false
}

@InvokeArg
class RecorderEventArgs {
    /** One of the core's events as JSON text. `src/recorder.rs` lets only some through. */
    var event: String = ""
}

@InvokeArg
class SessionArgs {
    var session: String = ""
}

@InvokeArg
class MeterArgs {
    var on: Boolean = false
    var microphone: String? = null
}

/**
 * The voice recorder's door to the web side (`src/recorder.rs`). A build without voice notes has no
 * recorder service in its manifest; there every answer is "not available".
 */
@TauriPlugin(
    permissions = [
        Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone"),
        Permission(strings = ["android.permission.POST_NOTIFICATIONS"], alias = "notifications"),
    ],
)
class IeumVoicePlugin(private val activity: Activity) : Plugin(activity) {
    private val app = activity.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private val files = Executors.newSingleThreadExecutor()
    private var webView: WebView? = null
    private val link = RecorderLink(app, ::announce)
    private val meter = LevelMeter(app, ::texts)

    /** Whether this build has the recorder, and this device a microphone for it. */
    private val available: Boolean by lazy {
        try {
            app.packageManager.getServiceInfo(
                ComponentName(app, VoiceRecorderService::class.java), 0,
            )
            // Throws when the library was not built for this device.
            RecorderCore.lowAtStart() > 0
        } catch (_: android.content.pm.PackageManager.NameNotFoundException) {
            false
        } catch (_: LinkageError) {
            false
        }
    }

    override fun load(webView: WebView) {
        super.load(webView)
        this.webView = webView
        if (!available) return
        link.connect()
        link.lookForEnd()
        // A cold start brings the activity to the front before the plugins are there to hear it.
        val visible = (activity as? LifecycleOwner)?.lifecycle?.currentState
            ?.isAtLeast(Lifecycle.State.STARTED) == true
        if (visible) link.front(true)
    }

    override fun onResume(activity: AppCompatActivity) {
        super.onResume(activity)
        if (available) link.front(true)
    }

    override fun onStop(activity: AppCompatActivity) {
        super.onStop(activity)
        meter.stop()
        if (available) link.front(false)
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
                    "window.dispatchEvent(new CustomEvent('ieum:voice-recorder'));", null,
                )
            } catch (_: RuntimeException) {
                // The web view is going away. The next page asks by itself.
            }
        }
    }

    @Command
    fun state(invoke: Invoke) {
        main.post { invoke.resolve(stateNow()) }
    }

    private fun stateNow(): JSObject {
        val answer = JSObject()
        answer.put("available", available)
        if (!available) return answer
        val report = link.report()
        answer.put("session", link.session() ?: JSONObject.NULL)
        answer.put("status", report?.opt("status") ?: JSONObject.NULL)
        answer.put("interrupted", link.interrupted() ?: JSONObject.NULL)
        answer.put("news", JSArray(link.takeNews()))
        answer.put("permission", permission("microphone"))
        answer.put("microphones", Microphones.list(app, texts()))
        answer.put("level", meter.level() ?: JSONObject.NULL)
        answer.put("lowSpace", app.dataDir.usableSpace < RecorderCore.lowAtStart())
        return answer
    }

    private fun texts() = RecorderNotices.texts(app, link.language)

    private fun permission(alias: String): String =
        (getPermissionState(alias) ?: PermissionState.DENIED).toString()

    /**
     * Begins a recording, or goes on in an interrupted one. Asks for the microphone, and at the
     * first time for notifications; recording works without the latter.
     */
    @Command
    fun begin(invoke: Invoke) {
        if (!available) return invoke.reject("not-available")
        val asked = listOf("microphone", "notifications").filter {
            val undecided = getPermissionState(it) != PermissionState.GRANTED &&
                (it == "microphone" || getPermissionState(it) == PermissionState.PROMPT)
            undecided && (it != "notifications" || Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
        }
        if (asked.isEmpty()) permitted(invoke)
        else requestPermissionForAliases(asked.toTypedArray(), invoke, "permitted")
    }

    @PermissionCallback
    fun permitted(invoke: Invoke) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            return invoke.reject("not-allowed")
        }
        val args = invoke.parseArgs(BeginRecordingArgs::class.java)
        if (!VoiceFolders.isId(args.session)) return invoke.reject("damaged")
        main.post {
            meter.stop()
            val resume = if (args.resume) "recorder" else null
            link.begin(args.session, args.microphone, args.language, resume) { refusal ->
                if (refusal == null) invoke.resolve() else invoke.reject(refusal)
            }
        }
    }

    @Command
    fun send(invoke: Invoke) {
        val event = invoke.parseArgs(RecorderEventArgs::class.java).event
        main.post {
            if (link.send(event)) invoke.resolve() else invoke.reject("not-recording")
        }
    }

    /** Ends a folder that nobody records into any more; all its sound is kept. */
    @Command
    fun recover(invoke: Invoke) {
        if (!available) return invoke.reject("not-available")
        val session = invoke.parseArgs(SessionArgs::class.java).session
        if (!VoiceFolders.isId(session)) return invoke.reject("damaged")
        files.execute {
            try {
                val done = RecorderCore.recover(VoiceFolders.of(app, session).path)
                main.post {
                    link.settled(session)
                    invoke.resolve(JSObject(done))
                }
            } catch (e: IllegalStateException) {
                invoke.reject(e.message ?: "damaged")
            }
        }
    }

    /** Measures the loudness while the start screen shows it. Needs the permission already. */
    @Command
    fun meter(invoke: Invoke) {
        val args = invoke.parseArgs(MeterArgs::class.java)
        main.post {
            val may = available && getPermissionState("microphone") == PermissionState.GRANTED
            if (args.on && may && link.session() == null) meter.start(args.microphone) else meter.stop()
            invoke.resolve()
        }
    }

    /** The app's page in the system settings, where a refused microphone can be allowed. */
    @Command
    fun openSettings(invoke: Invoke) {
        val page = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", app.packageName, null),
        )
        try {
            activity.startActivity(page)
            invoke.resolve()
        } catch (_: RuntimeException) {
            invoke.reject("not-available")
        }
    }
}
