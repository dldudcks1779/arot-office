package com.ieumoffice.mobile.plugin.voice

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.PowerManager
import android.os.RemoteCallbackList
import android.os.RemoteException
import android.util.Log
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * Records in a process of its own (`:recorder`), one recording at a time.
 *
 * The core in Rust writes the sound and decides what a break, a call or an answer means. This class
 * does what it says: opens and closes microphones, keeps the notification, and tells the core about
 * calls and devices. All of it happens on one thread ([hands]), except `startForeground`, which the
 * system wants at once.
 *
 * Since Android 11 a service may use the microphone only when it was started while the app was in
 * front. So the service never ends during a recording, however long it waits, and when its process
 * dies only the app can bring it back ([RecorderLink]); the service then just says so.
 */
class VoiceRecorderService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private lateinit var thread: HandlerThread
    private lateinit var hands: Handler
    private lateinit var audio: AudioManager
    private val watchers = object : RemoteCallbackList<IVoiceWatcher>() {
        override fun onCallbackDied(callback: IVoiceWatcher) = appLeft()
    }

    @Volatile private var inFront = false
    @Volatile private var recording: Recording? = null

    /**
     * The service stops with this number and never without one. After a crash the system hands old
     * starts in again, and stopping for one of them must not end what a newer start has begun.
     */
    private var lastStart = 0

    override fun onCreate() {
        super.onCreate()
        audio = getSystemService(AudioManager::class.java)
        thread = HandlerThread("voice-recorder").apply { start() }
        hands = Handler(thread.looper)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        lastStart = startId
        when (intent?.action) {
            BEGIN -> return begin(intent, flags and START_FLAG_REDELIVERY != 0)
            FINISH -> recording?.send(FINISHED_BY_PERSON)
            SHOW_AGAIN -> recording?.let { r -> hands.post { r.show() } }
        }
        if (recording == null) stopSelf(lastStart)
        return START_NOT_STICKY
    }

    private fun begin(intent: Intent, again: Boolean): Int {
        val session = intent.getStringExtra(SESSION)
        val notices = RecorderNotices(this, intent.getStringExtra(LANGUAGE))
        val running = recording
        // The system wants to see this from every start, also from one that comes to nothing.
        val refusal = when {
            !VoiceFolders.isId(session) || session == null -> "damaged"
            again && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> "not-in-front"
            !goForeground(running, notices) -> "not-in-front"
            running != null && running.session != session -> "in-use"
            else -> null
        }
        if (refusal != null || session == null) {
            answer(intent, refusal)
            if (running == null) {
                if (again && session != null) notices.stopped(session)
                stopSelf(lastStart)
            }
            return START_NOT_STICKY
        }
        if (running != null) {
            answer(intent, null)
            return START_REDELIVER_INTENT
        }
        val why = if (again) "recorder" else intent.getStringExtra(RESUME)
        val settings = JSONObject()
            .put("microphone", intent.getStringExtra(MICROPHONE) ?: Microphones.best(this))
            .put("resume", why ?: JSONObject.NULL)
        try {
            val folder = VoiceFolders.of(this, session).path
            val begun = Recording(session, RecorderCore.start(folder, settings.toString()), notices)
            recording = begun
            begun.run()
            answer(intent, null)
        } catch (e: IllegalStateException) {
            // One of the core's words, never a path.
            Log.w(LOG_TAG, "could not begin: ${e.message}")
            answer(intent, e.message ?: "damaged")
            leaveForeground()
            stopSelf(lastStart)
            return START_NOT_STICKY
        }
        // After the process was killed the system hands the same intent in again.
        return START_REDELIVER_INTENT
    }

    /** `false` when the system does not allow it, because the app is not in front. */
    private fun goForeground(running: Recording?, notices: RecorderNotices): Boolean {
        val notification = running?.notification() ?: notices.ongoing(null, System.currentTimeMillis())
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                startForeground(RecorderNotices.ID, notification, type)
            } else {
                startForeground(RecorderNotices.ID, notification)
            }
            true
        } catch (e: RuntimeException) {
            // SecurityException, ForegroundServiceStartNotAllowedException
            Log.w(LOG_TAG, "no foreground service: ${e.javaClass.simpleName}")
            false
        }
    }

    private fun leaveForeground() = stopForeground(STOP_FOREGROUND_REMOVE)

    private fun answer(intent: Intent, refusal: String?) {
        @Suppress("DEPRECATION")
        val to = intent.getParcelableExtra<Messenger>(ANSWER) ?: return
        val message = Message.obtain()
        message.data = Bundle().apply { putString(REFUSAL, refusal) }
        try {
            to.send(message)
        } catch (_: RemoteException) {
            // Whoever asked is gone. The recording is not.
        }
    }

    /** The app was swiped away. Nothing to do: the recording and its notification stay. */
    override fun onTaskRemoved(rootIntent: Intent?) = appLeft()

    /** What the app's screens could tell until now, only a notification can tell from here on. */
    private fun appLeft() {
        inFront = false
        val running = recording ?: return
        hands.post { running.tellStanding() }
    }

    /** The system ends the service while it records. There are a few seconds at most. */
    override fun onDestroy() {
        recording?.let { r ->
            r.send(SYSTEM_ENDING)
            r.lines.join(ENDING_MS)
        }
        watchers.kill()
        thread.quitSafely()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder = object : IVoiceRecorder.Stub() {
        override fun report(): String {
            val running = recording
            val status = running?.let { RecorderCore.status(it.core) }?.let(::JSONObject)
            return JSONObject()
                .put("session", running?.session ?: JSONObject.NULL)
                .put("status", status ?: JSONObject.NULL)
                .toString()
        }

        override fun send(event: String) {
            val running = recording ?: return
            if (JSONObject(event).optString("type") in ENDS) running.endedByScreen = true
            running.send(event)
        }

        override fun watch(watcher: IVoiceWatcher) {
            watchers.register(watcher)
        }

        override fun front(inFront: Boolean) {
            if (!inFront) return appLeft()
            this@VoiceRecorderService.inFront = true
            val running = recording ?: return
            running.send(APP_CAME)
            hands.post { running.notices.clearAlerts() }
        }
    }

    /** Only on [hands]: a broadcast must not begin inside another one. */
    private fun tellWatchers(line: String) {
        for (i in 0 until watchers.beginBroadcast()) {
            try {
                watchers.getBroadcastItem(i).told(line)
            } catch (_: RemoteException) {
                // It is dropped from the list by itself.
            }
        }
        watchers.finishBroadcast()
    }

    /** The one recording there is. Everything but [send] and [notification] runs on [hands]. */
    private inner class Recording(
        val session: String,
        val core: Long,
        val notices: RecorderNotices,
    ) {
        @Volatile var endedByScreen = false
        @Volatile private var status: JSONObject? = null
        @Volatile private var statusAt = System.currentTimeMillis()

        /** The standing notices that were posted. Forgotten once they are no longer true. */
        private val posted = mutableSetOf<String>()
        private val microphones = LinkedHashMap<Long, Microphone>()

        /** Why the system has the microphone, as the core was last told about the streams of now. */
        private var taken: String? = null

        /** The core was told that the system has it, and not yet that it is free again. */
        private var isHeld = false
        private var ended: String? = null
        private val wakeLock = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ieumoffice:voice-recorder")

        /** Takes the core's lines as long as there are any. */
        val lines = thread(start = false, name = "voice-commands") {
            while (true) {
                val line = RecorderCore.next(core, WAIT_MS) ?: break
                if (line.isNotEmpty()) hands.post { obey(line) }
            }
            hands.post { over() }
        }

        private val devices = object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>?) = tellDevices()
            override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>?) = tellDevices()
        }

        /** Not everything about a call is announced, so it is also looked at. */
        private val look = object : Runnable {
            override fun run() {
                lookAtMicrophone()
                hands.postDelayed(this, LOOK_MS)
            }
        }

        fun run() {
            // As long as a recording lives, also while it waits: breaks are counted, and the
            // microphone is asked for again.
            @Suppress("WakelockTimeout")
            wakeLock.acquire()
            hands.post {
                // Also the one that said the recording had stopped.
                notices.clearAlerts()
                notices.clearEnded()
                notices.clearFinished()
                tellDevices()
                audio.registerAudioDeviceCallback(devices, hands)
                look.run()
            }
            lines.start()
        }

        fun send(event: String) {
            RecorderCore.event(core, event)
        }

        fun notification() = notices.ongoing(status, statusAt)

        fun show() {
            if (recording === this) notices.show(notification())
        }

        private fun obey(line: String) {
            val told = JSONObject(line)
            when (told.optString("type")) {
                "open" -> open(told)
                "close" -> close(if (told.isNull("number")) null else told.getLong("number"))
                "status" -> {
                    val now = told.getJSONObject("status")
                    status = now
                    statusAt = System.currentTimeMillis()
                    show()
                    val types = standing().map { it.getString("type") }.toSet()
                    posted.retainAll(types)
                    notices.keepAlerts(types)
                    tellWatchers(line)
                }
                "notify" -> {
                    // In front the app tells it, on whichever of its screens the person is.
                    if (!inFront) alert(told.getJSONObject("notice"))
                    tellWatchers(line)
                }
                "finished" -> {
                    ended = told.optString("reason")
                    tellWatchers(line)
                }
            }
        }

        /** The notices that are true now. */
        private fun standing(): List<JSONObject> {
            val list = status?.optJSONArray("notices") ?: return emptyList()
            return (0 until list.length()).map(list::getJSONObject)
        }

        private fun alert(notice: JSONObject) {
            posted += notice.getString("type")
            notices.alert(notice)
        }

        /**
         * The app was left: what still holds goes on being true when nobody looks at it any more. Also
         * what the recording screen showed: it may have been lit with nobody there.
         */
        fun tellStanding() {
            if (inFront || recording !== this) return
            standing().filter { it.getString("type") !in posted }.forEach(::alert)
        }

        private fun open(told: JSONObject) {
            val number = told.getLong("number")
            val keep = told.getBoolean("keepCurrent")
            val before = if (keep) emptyList() else microphones.values.toList()
            if (!keep) close(null)
            val device = if (told.isNull("device")) null else told.getString("device")
            val microphone = Microphone(
                context = this@VoiceRecorderService,
                texts = notices.texts,
                number = number,
                device = device,
                before = before,
                handler = hands,
                sound = { from, pcm, count, rate, at ->
                    RecorderCore.sound(core, from.number, pcm, count, rate, 1, at)
                },
                tell = { send(it.toString()) },
                attentionChanged = { hands.post { lookAtMicrophone() } },
            )
            microphones[number] = microphone
            microphone.start()
        }

        private fun close(number: Long?) {
            if (number == null) {
                microphones.values.forEach(Microphone::close)
                microphones.clear()
                // Told again if it still holds when the next one is open.
                taken = null
            } else {
                microphones.remove(number)?.close()
            }
        }

        private fun lookAtMicrophone() {
            val silenced = microphones.values.lastOrNull { it.isAlive }?.silenced() ?: return
            if (!silenced) {
                // Also when the stream that was silenced has been closed since.
                if (isHeld) send(INTERRUPTION_ENDED)
                isHeld = false
                taken = null
                return
            }
            val reason = if (audio.mode in CALLS) "call" else "microphone"
            // Another app may hold it before the phone says that this is a call.
            if (taken == null || (taken != reason && reason == "call")) {
                taken = reason
                isHeld = true
                send(JSONObject().put("type", "interrupted").put("reason", reason).toString())
            }
        }

        private fun tellDevices() {
            val list = Microphones.list(this@VoiceRecorderService, notices.texts)
            send(JSONObject().put("type", "devices").put("devices", list).toString())
        }

        private fun over() {
            hands.removeCallbacks(look)
            audio.unregisterAudioDeviceCallback(devices)
            close(null)
            RecorderCore.forget(core)
            notices.clearAlerts()
            if (!endedByScreen) notices.ended(ended.orEmpty())
            wakeLock.release()
            main.post {
                recording = null
                leaveForeground()
                stopSelf(lastStart)
            }
        }
    }

    companion object {
        private const val LOG_TAG = "IeumVoice"
        private const val WAIT_MS = 60_000L
        private const val LOOK_MS = 1_000L
        private const val ENDING_MS = 3_500L

        internal const val BEGIN = "com.ieumoffice.mobile.voice.BEGIN"
        internal const val FINISH = "com.ieumoffice.mobile.voice.FINISH"
        internal const val SHOW_AGAIN = "com.ieumoffice.mobile.voice.SHOW_AGAIN"
        private const val SESSION = "session"
        private const val MICROPHONE = "microphone"
        private const val LANGUAGE = "language"
        private const val RESUME = "resume"
        private const val ANSWER = "answer"

        /** In the answer: why nothing began, or null. */
        internal const val REFUSAL = "refusal"

        private const val FINISHED_BY_PERSON = """{"type":"finish","reason":"person"}"""
        private const val SYSTEM_ENDING = """{"type":"system-ending"}"""
        private const val INTERRUPTION_ENDED = """{"type":"interruption-ended"}"""
        private const val APP_CAME = """{"type":"app-came"}"""
        private val ENDS = setOf("finish", "discard-and-finish")
        private val CALLS = setOf(
            AudioManager.MODE_RINGTONE,
            AudioManager.MODE_IN_CALL,
            AudioManager.MODE_IN_COMMUNICATION,
        )

        /** [resume] is why the folder's last recorder is gone, null for a new recording. */
        internal fun begin(
            context: Context,
            session: String,
            microphone: String?,
            language: String?,
            resume: String?,
            answer: Messenger?,
        ): Intent = Intent(context, VoiceRecorderService::class.java)
            .setAction(BEGIN)
            .putExtra(SESSION, session)
            .putExtra(MICROPHONE, microphone)
            .putExtra(LANGUAGE, language)
            .putExtra(RESUME, resume)
            .putExtra(ANSWER, answer)
    }
}
