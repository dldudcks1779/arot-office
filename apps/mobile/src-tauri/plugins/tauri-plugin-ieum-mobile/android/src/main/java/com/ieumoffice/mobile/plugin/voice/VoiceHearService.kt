package com.ieumoffice.mobile.plugin.voice

import android.app.ActivityManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Message
import android.os.Messenger
import android.os.PowerManager
import android.os.RemoteCallbackList
import android.os.RemoteException
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import java.io.File
import kotlin.concurrent.thread

/**
 * Writes notes down in a process of its own (`:hearing`), and fetches the models for it.
 *
 * It is not the app's process, because the engine ends its process when something in it is wrong, and
 * not the recorder's, which must have nothing beside it. The line of notes and the engine are in Rust
 * ([HearCore]); this class keeps the process alive with a notification while there is something to do,
 * and looks whether a recording runs, the phone is hot or memory is short. It ends by itself when the
 * line is empty. All of its state belongs to one thread ([hands]).
 */
class VoiceHearService : Service() {
    private lateinit var thread: HandlerThread
    private lateinit var hands: Handler
    private lateinit var lines: Thread
    private lateinit var ends: HearEnds
    private lateinit var wakeLock: PowerManager.WakeLock
    private val watchers = RemoteCallbackList<IVoiceWatcher>()

    @Volatile private var notices: HearNotices? = null
    @Volatile private var ending = false

    /** The last start that has been dealt with. Stopping for it does not end a newer one. */
    private var lastStart = 0

    private var fetch: ModelFetch? = null

    /** The models were asked for by themselves, not for a note. */
    private var fetchAlone = false

    /** Notes that wait for the models. */
    private val pending = ArrayList<JSONObject>()
    private var shown = ""

    /** The models can come so fast that every change is one too many for the notification. */
    private val pace: NoticePace = NoticePace(
        now = SystemClock::elapsedRealtime,
        later = { ms -> hands.postDelayed({ pace.due() }, ms) },
        show = { notices?.let { it.show(it.ongoing(JSONObject(shown))) } },
    )

    /** The service has said itself how the last note ended. */
    @Volatile private var timeIsOver = false

    override fun onCreate() {
        super.onCreate()
        HearCore.open(File(dataDir, "voice").path)
        ends = HearEnds(this)
        thread = HandlerThread("voice-hearing").apply { start() }
        hands = Handler(thread.looper)
        wakeLock = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ieumoffice:voice-hearing")
        // As long as there is something to do; the service ends when there is not.
        @Suppress("WakelockTimeout")
        wakeLock.acquire()
        lines = thread(name = "voice-hearing-lines") {
            while (!ending) {
                val line = HearCore.next(WAIT_MS)
                if (line.isEmpty() || (!ending && hands.post { obey(JSONObject(line)) })) continue
                // The service is over and this one came last.
                JSONObject(line).takeIf { it.optString("type") == "ended" && !timeIsOver }?.let(ends::put)
            }
        }
        hands.post(look)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            hands.post {
                lastStart = startId
                stop("", "stopped")
            }
            return START_NOT_STICKY
        }
        val language = intent?.getStringExtra(LANGUAGE)
        val notices = HearNotices(this, language).also { this.notices = it }
        val refusal = goForeground(notices)
        if (intent == null || refusal != null) {
            intent?.let { answer(it, refusal) }
            hands.post {
                lastStart = startId
                endWhenIdle()
            }
            return START_NOT_STICKY
        }
        notices.clear()
        hands.post {
            lastStart = startId
            answer(intent, begin(intent))
            changed()
        }
        // After the process was killed the app asks again; what was heard is in the note's folder.
        return START_NOT_STICKY
    }

    /** Null, or why the system does not allow it. */
    private fun goForeground(notices: HearNotices): String? = try {
        val notification = notices.ongoing(if (shown.isEmpty()) null else JSONObject(shown))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(HearNotices.ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(HearNotices.ID, notification)
        }
        null
    } catch (e: RuntimeException) {
        // ForegroundServiceStartNotAllowedException, for either reason.
        Log.w(LOG_TAG, "no foreground service: ${e.javaClass.simpleName}")
        if (seen()) "time" else "not-in-front"
    }

    private fun answer(intent: Intent, refusal: String?) {
        @Suppress("DEPRECATION")
        val to = intent.getParcelableExtra<Messenger>(ANSWER) ?: return
        val message = Message.obtain()
        message.data = Bundle().apply { putString(REFUSAL, refusal) }
        try {
            to.send(message)
        } catch (_: RemoteException) {
            // Whoever asked is gone.
        }
    }

    /** Takes a note into the line, and fetches what is missing when the intent allows it. */
    private fun begin(intent: Intent): String? {
        val job = intent.getStringExtra(JOB)
        val refusal = if (job == null) "no-model" else HearCore.hear(job)
        val mayFetch = intent.hasExtra(WIFI_ONLY)
        if (refusal != "no-model" || !mayFetch) return refusal
        if (job == null) fetchAlone = true else pending.add(JSONObject(job))
        val wifiOnly = intent.getBooleanExtra(WIFI_ONLY, true)
        fetch?.let {
            it.use(wifiOnly)
            return null
        }
        lateinit var begun: ModelFetch
        begun = ModelFetch(
            this, wifiOnly,
            changed = { hands.post(::changed) },
            ended = { why -> hands.post { if (fetch === begun) fetched(why) } },
        )
        fetch = begun
        begun.start()
        return null
    }

    private fun fetched(why: String?) {
        fetch = null
        val waited = pending.toList()
        pending.clear()
        for (job in waited) {
            val refusal = why ?: HearCore.hear(job.toString()) ?: continue
            ended(job.getString("session"), job.optBoolean("redo"), refusal)
        }
        if (fetchAlone) ended(null, false, why ?: "done")
        fetchAlone = false
        changed()
    }

    private fun ended(session: String?, redo: Boolean, why: String) = ended(
        JSONObject().put("type", "ended").put("session", session ?: JSONObject.NULL)
            .put("redo", redo).put("why", why),
    )

    private fun ended(line: JSONObject) {
        ends.put(line)
        // Comparing voices is nothing anybody waits for: the note had its text before.
        if (!seen() && !line.optBoolean("quiet")) notices?.ended(line.getString("why"), ofNote = !line.isNull("session"))
    }

    /** Whether a screen of the app is there to show it. */
    private fun seen(): Boolean {
        val processes = getSystemService(ActivityManager::class.java)?.runningAppProcesses.orEmpty()
        return processes.any {
            it.processName == packageName &&
                it.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
        }
    }

    private fun obey(line: JSONObject) {
        if (line.optString("type") == "ended" && !timeIsOver) ended(line)
        changed()
    }

    private fun stop(session: String, why: String) {
        HearCore.stop(session, why)
        for (job in pending.filter { session.isEmpty() || it.optString("session") == session }) {
            pending.remove(job)
            ended(job.getString("session"), job.optBoolean("redo"), why)
        }
        if (session.isEmpty() && fetchAlone) {
            fetchAlone = false
            ended(null, false, why)
        }
        if (pending.isEmpty() && !fetchAlone) {
            // Whoever asks again gets a new one at once, which waits for this to let go of the file.
            fetch?.stop()
            fetch = null
        }
        changed()
    }

    private fun report(): JSONObject {
        val report = JSONObject(HearCore.now())
        val waiting = report.getJSONArray("waiting")
        for (job in pending) {
            waiting.put(
                JSONObject().put("session", job.getString("session")).put("redo", job.optBoolean("redo")),
            )
        }
        val fetch = fetch ?: return report.put("fetch", JSONObject.NULL)
        return report.put(
            "fetch",
            JSONObject().put("bytes", fetch.bytes).put("have", fetch.have)
                .put("waiting", fetch.waiting ?: JSONObject.NULL),
        )
    }

    private fun changed() {
        val report = report()
        val now = report.toString()
        if (now != shown) {
            shown = now
            pace.changed()
            for (i in 0 until watchers.beginBroadcast()) {
                try {
                    watchers.getBroadcastItem(i).told("")
                } catch (_: RemoteException) {
                    // It is dropped from the list by itself.
                }
            }
            watchers.finishBroadcast()
        }
        endWhenIdle()
    }

    private fun endWhenIdle() {
        val report = report()
        val busy = fetch != null || pending.isNotEmpty() || !report.isNull("current") ||
            report.getJSONArray("waiting").length() > 0
        if (!busy) stopSelf(lastStart)
    }

    /** Nothing tells of these, so they are looked at. */
    private val look = object : Runnable {
        override fun run() {
            HearCore.rest(if (recording()) "pause" else "")
            val why = when {
                memoryIsShort() -> "memory"
                isHot() -> "hot"
                else -> null
            }
            if (why != null && !report().isNull("current")) stop("", why)
            // Should a line ever get lost, nothing may stay on for it.
            if (lastStart != 0) endWhenIdle()
            hands.postDelayed(this, LOOK_MS)
        }
    }

    private fun recording(): Boolean {
        // Deprecated because it lists only the app's own services by now, which is all it is for here.
        @Suppress("DEPRECATION")
        return getSystemService(ActivityManager::class.java)?.getRunningServices(Int.MAX_VALUE).orEmpty()
            .any { it.service.className == VoiceRecorderService::class.java.name && it.started }
    }

    private fun memoryIsShort(): Boolean {
        val memory = ActivityManager.MemoryInfo()
        getSystemService(ActivityManager::class.java)?.getMemoryInfo(memory)
        return memory.lowMemory
    }

    private fun isHot(): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val status = getSystemService(PowerManager::class.java)?.currentThermalStatus ?: 0
            return status >= PowerManager.THERMAL_STATUS_SEVERE
        }
        val battery = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        return (battery?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0) >= HOT_BATTERY
    }

    /**
     * Since Android 15 a day has six hours for services of this kind. When they are over, the service
     * has a few seconds to end, or the system ends the app.
     */
    override fun onTimeout(startId: Int, fgsType: Int) {
        hands.post { stop("", "time") }
        hands.postDelayed({
            // The engine does not always let go in time. What it had finished is in the note's file.
            timeIsOver = true
            report().optJSONObject("current")?.let {
                ended(it.getString("session"), it.optBoolean("redo"), "time")
            }
            stopSelf()
        }, TIMEOUT_MS)
    }

    override fun onBind(intent: Intent?): IBinder = object : IVoiceHearing.Stub() {
        override fun report(): String = onHands { this@VoiceHearService.report().toString() } ?: "{}"
        override fun stop(session: String) {
            hands.post { this@VoiceHearService.stop(session, "stopped") }
        }
        override fun removeModels(): Boolean = onHands {
            this@VoiceHearService.stop("", "no-model")
            HearCore.removeModels()
        } ?: false
        override fun watch(watcher: IVoiceWatcher) {
            watchers.register(watcher)
        }
    }

    /** Does it on [hands] and waits for the answer. */
    private fun <T> onHands(work: () -> T): T? {
        val task = java.util.concurrent.FutureTask(work)
        if (!hands.post(task)) return null
        return try {
            task.get()
        } catch (_: java.util.concurrent.ExecutionException) {
            null
        }
    }

    override fun onDestroy() {
        ending = true
        fetch?.stop()
        watchers.kill()
        thread.quitSafely()
        // Also wakes the thread that waits for lines. The next service must not share them with it.
        HearCore.stop("", "stopped")
        lines.join(WAIT_MS)
        // The system has taken the notification away. Whatever was shown since would stay for ever.
        thread.join(WAIT_MS)
        notices?.over()
        wakeLock.release()
        super.onDestroy()
    }

    companion object {
        private const val LOG_TAG = "IeumVoice"
        private const val WAIT_MS = 1_000L
        private const val LOOK_MS = 2_000L
        private const val TIMEOUT_MS = 3_000L

        /** Tenths of a degree. */
        private const val HOT_BATTERY = 450

        internal const val STOP = "com.ieumoffice.mobile.voice.STOP_HEARING"
        private const val JOB = "job"
        private const val LANGUAGE = "language"

        /** There only when missing models may be fetched. */
        private const val WIFI_ONLY = "wifiOnly"
        private const val ANSWER = "answer"

        /** In the answer: why nothing began, or null. */
        internal const val REFUSAL = "refusal"

        /** [job] is null to fetch the models only; [wifiOnly] is null to fetch nothing. */
        internal fun begin(
            context: Context,
            job: String?,
            wifiOnly: Boolean?,
            language: String?,
            answer: Messenger,
        ): Intent = Intent(context, VoiceHearService::class.java)
            .putExtra(JOB, job)
            .putExtra(LANGUAGE, language)
            .putExtra(ANSWER, answer)
            .apply { if (wifiOnly != null) putExtra(WIFI_ONLY, wifiOnly) }
    }
}
