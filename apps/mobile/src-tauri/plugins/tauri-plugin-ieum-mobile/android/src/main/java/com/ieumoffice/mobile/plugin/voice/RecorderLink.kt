package com.ieumoffice.mobile.plugin.voice

import android.app.ActivityManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.RemoteException
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * The app's end of the recorder in the other process. It attaches to whatever recording there is,
 * also one that was begun before this process, and brings the recorder back when its process dies.
 * Lives on the main thread.
 */
internal class RecorderLink(private val context: Context, private val changed: () -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val memory = context.getSharedPreferences(MEMORY, Context.MODE_PRIVATE)
    private var recorder: IVoiceRecorder? = null
    private var inFront = false

    /** A recording was settled while nobody saw the app: the word to save it still stands. */
    private var tookIn = false

    /** A recording whose recorder died under this process's eyes: it goes on by itself. */
    private var bringBack: String? = null
    private val deaths = ArrayDeque<Long>()
    private val news = ArrayDeque<JSONObject>()

    /** The app's language as the last recording was told it. */
    val language: String?
        get() = memory.getString(LANGUAGE, null)

    /** The recording that was begun and has not been heard to end. Outlives this process. */
    private var begun: String?
        get() = memory.getString(BEGUN, null)
        set(value) = memory.edit().putString(BEGUN, value).apply()

    private val watcher = object : IVoiceWatcher.Stub() {
        override fun told(line: String) {
            main.post { hear(JSONObject(line)) }
        }
    }

    private val connection: ServiceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val connected = IVoiceRecorder.Stub.asInterface(service) ?: return
            recorder = connected
            ask {
                connected.watch(watcher)
                connected.front(inFront)
            }
            changed()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            recorder = null
            // This binding does not hear of the next recorder once the service has ended.
            disconnect()
            connect()
            val session = begun
            if (session != null) died(session)
            changed()
        }
    }

    /** Attaches as soon as the service runs. Never starts it. */
    fun connect() {
        context.bindService(Intent(context, VoiceRecorderService::class.java), connection, 0)
    }

    /**
     * A recording can end while this process is gone: from its notification, or on a full disk.
     * Nobody was there to hear it, so its folder is asked. The recorder does not write [memory]
     * itself, because preferences are not safe across processes.
     */
    fun lookForEnd() {
        val session = begun
        if (session == null || running()) return
        thread(name = "voice-look-for-end") {
            if (!VoiceFolders.isId(session) || !VoiceFolders.isFinished(context, session)) return@thread
            main.post {
                if (begun != session || running()) return@post
                settled(session)
                changed()
            }
        }
    }

    private fun disconnect() {
        context.unbindService(connection)
    }

    /** [done] gets null, or the word that says why nothing began. */
    fun begin(
        session: String,
        microphone: String?,
        language: String?,
        resume: String?,
        done: (String?) -> Unit,
    ) {
        val answer = Handler(Looper.getMainLooper()) { message: Message ->
            val refusal = message.data.getString(VoiceRecorderService.REFUSAL)
            if (refusal == null) begun = session
            // It had ended before it was to go on, so it did not break off.
            if (refusal == "closed") settled(session)
            done(refusal)
            changed()
            true
        }
        memory.edit().putString(LANGUAGE, language).putString(MICROPHONE, microphone).apply()
        val intent = VoiceRecorderService.begin(
            context, session, microphone, language, resume, Messenger(answer),
        )
        try {
            context.startForegroundService(intent)
        } catch (e: RuntimeException) {
            // ForegroundServiceStartNotAllowedException, SecurityException
            Log.w(LOG_TAG, "could not start the recorder: ${e.javaClass.simpleName}")
            done("not-in-front")
        }
    }

    fun send(event: String): Boolean = ask { it.send(event) } != null

    /** The recording there is, as the recorder reports it. Null when none runs. */
    fun report(): JSONObject? {
        val report = ask { JSONObject(it.report()) } ?: return null
        return if (report.isNull("session")) null else report
    }

    /** The recording that runs. For a moment after it begins there is no [report] of it yet. */
    fun session(): String? = report()?.getString("session") ?: if (running()) begun else null

    /** A recording that does not run although nobody heard it end. */
    fun interrupted(): String? = if (running()) null else begun

    /** Whether the service is there, also before it is connected. */
    private fun running(): Boolean {
        if (recorder != null) return true
        val services = context.getSystemService(ActivityManager::class.java)
        // Deprecated because it lists only the app's own services by now, which is all it is for here.
        @Suppress("DEPRECATION")
        return services?.getRunningServices(Int.MAX_VALUE).orEmpty()
            .any { it.service.className == VoiceRecorderService::class.java.name && it.started }
    }

    /**
     * The interrupted recording has been dealt with: continued, finished or given up. If it had ended
     * by itself, the notification that says why stays. The one that asks to save it stays until
     * somebody sees the app: it also gets here behind a locked screen, right after [Finish] there.
     */
    fun settled(session: String) {
        if (begun == session) begun = null
        if (bringBack == session) bringBack = null
        val notices = RecorderNotices(context, language)
        notices.clearAlerts()
        if (inFront) notices.clearFinished() else tookIn = true
    }

    /** What was told since the last question, oldest first. */
    fun takeNews(): List<JSONObject> = news.toList().also { news.clear() }

    fun front(inFront: Boolean) {
        this.inFront = inFront
        ask { it.front(inFront) }
        if (!inFront) return
        if (tookIn) {
            tookIn = false
            RecorderNotices(context, language).clearFinished()
        }
        val wanted = memory.getString(WANTED, null)
        if (wanted != null) {
            memory.edit().remove(WANTED).apply()
            if (wanted == interrupted()) bringBack = wanted
        }
        bringBack?.let(::goOn)
    }

    private fun hear(line: JSONObject) {
        when (line.optString("type")) {
            "finished" -> {
                begun = null
                remember(line)
            }
            "notify" -> remember(line.getJSONObject("notice"))
        }
        changed()
    }

    private fun remember(line: JSONObject) {
        news.addLast(line)
        while (news.size > MOST_NEWS) news.removeFirst()
    }

    private fun died(session: String) {
        val now = SystemClock.elapsedRealtime()
        deaths.addLast(now)
        deaths.removeAll { now - it > DEATHS_WITHIN_MS }
        // A recorder that dies again and again is left to the person.
        bringBack = if (deaths.size <= MOST_DEATHS) session else null
        if (inFront && bringBack != null) goOn(session)
        else RecorderNotices(context, language).stopped(session)
    }

    private fun goOn(session: String) {
        bringBack = null
        begin(
            session,
            memory.getString(MICROPHONE, null),
            language,
            "recorder",
        ) {}
    }

    private fun <T : Any> ask(question: (IVoiceRecorder) -> T): T? = try {
        recorder?.let(question)
    } catch (_: RemoteException) {
        // Its process is gone; the connection says so next.
        null
    }

    companion object {
        private const val LOG_TAG = "IeumVoice"
        private const val MEMORY = "ieum_voice"
        private const val BEGUN = "begun"
        private const val WANTED = "wanted"
        private const val LANGUAGE = "language"
        private const val MICROPHONE = "microphone"
        private const val MOST_NEWS = 50
        private const val MOST_DEATHS = 3
        private const val DEATHS_WITHIN_MS = 60_000L

        /** The person asked for this recording to go on; it does when the app is in front. */
        fun wantResume(context: Context, session: String) {
            context.getSharedPreferences(MEMORY, Context.MODE_PRIVATE)
                .edit().putString(WANTED, session).apply()
        }
    }
}
