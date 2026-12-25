package com.ieumoffice.mobile.plugin.voice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.icu.text.MeasureFormat
import android.icu.util.Measure
import android.icu.util.MeasureUnit
import android.os.Build
import com.ieumoffice.mobile.plugin.R
import org.json.JSONObject
import java.util.Locale

/**
 * The recorder's notifications: the one that stays while it records, and those that tell of
 * something while the app is not in front. None makes a sound, because it would be recorded.
 */
internal class RecorderNotices(private val context: Context, language: String?) {
    val texts: Context = texts(context, language)

    private val manager = context.getSystemService(NotificationManager::class.java)

    init {
        val recording = NotificationChannel(
            RECORDING,
            texts.getString(R.string.ieum_voice_channel_recording),
            NotificationManager.IMPORTANCE_LOW,
        )
        recording.setShowBadge(false)
        val alerts = NotificationChannel(
            ALERTS,
            texts.getString(R.string.ieum_voice_channel_alerts),
            NotificationManager.IMPORTANCE_HIGH,
        )
        alerts.setSound(null, null)
        alerts.enableVibration(true)
        manager?.createNotificationChannels(listOf(recording, alerts))
    }

    /**
     * The notification of the running service. [status] is the core's, null before the first one, and
     * [toldAt] the wall clock when it came.
     */
    fun ongoing(status: JSONObject?, toldAt: Long): Notification {
        val state = status?.optString("state") ?: "recording"
        val recorded = status?.optLong("durationMs") ?: 0
        val call = status?.optJSONObject("openGap")?.optString("reason") == "call"
        val title = when {
            status?.optBoolean("saving") == true || state == "finished" -> R.string.ieum_voice_saving
            state == "recording" -> R.string.ieum_voice_recording
            state == "paused" -> R.string.ieum_voice_paused
            state == "waiting-user" -> R.string.ieum_voice_open_app
            call -> R.string.ieum_voice_waiting_call
            else -> R.string.ieum_voice_waiting
        }
        val builder = Notification.Builder(context, RECORDING)
            .setSmallIcon(R.drawable.ieum_ic_voice)
            .setContentTitle(texts.getString(title))
            .setContentIntent(openApp(null))
            .setDeleteIntent(service(VoiceRecorderService.SHOW_AGAIN))
            .setCategory(Notification.CATEGORY_SERVICE)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
        if (state == "recording") {
            // The system counts on by itself; breaks are told anew with the next status.
            builder.setUsesChronometer(true).setWhen(toldAt - recorded)
        } else {
            builder.setShowWhen(false)
                .setContentText(texts.getString(R.string.ieum_voice_so_far, clock(recorded)))
        }
        if (state != "finished") {
            val finish = Notification.Action.Builder(
                null,
                texts.getString(R.string.ieum_voice_finish),
                service(VoiceRecorderService.FINISH),
            )
            builder.addAction(finish.build())
        }
        return builder.build()
    }

    fun show(notification: Notification) = post(null, notification)

    /** A notice of the core, for someone who does not see the app. */
    fun alert(notice: JSONObject) {
        val type = notice.optString("type")
        val long = inWords(notice.optLong("lengthMs"))
        val (title, text) = when (type) {
            "ask-after-break" ->
                R.string.ieum_voice_ask_break to
                    texts.getString(R.string.ieum_voice_ask_break_text, long)
            "not-recording" ->
                R.string.ieum_voice_not_recording to
                    texts.getString(R.string.ieum_voice_not_recording_text, long)
            "switched" ->
                R.string.ieum_voice_switched to texts.getString(
                    R.string.ieum_voice_switched_text,
                    notice.optJSONObject("device")?.optString("name").orEmpty(),
                )
            "no-microphone" -> said(R.string.ieum_voice_no_microphone, R.string.ieum_voice_no_microphone_text)
            "microphone-not-allowed" -> said(R.string.ieum_voice_not_allowed, R.string.ieum_voice_not_allowed_text)
            "open-app" -> said(R.string.ieum_voice_open_app, R.string.ieum_voice_open_app_text)
            "no-sound" -> said(R.string.ieum_voice_no_sound, R.string.ieum_voice_no_sound_text)
            "no-speech" -> said(R.string.ieum_voice_no_speech, R.string.ieum_voice_no_speech_text)
            "paused-long" -> said(R.string.ieum_voice_paused_long, R.string.ieum_voice_paused_long_text)
            "disk-low" -> said(R.string.ieum_voice_disk_low, R.string.ieum_voice_disk_low_text)
            "cannot-write" -> said(R.string.ieum_voice_cannot_write, R.string.ieum_voice_cannot_write_text)
            else -> return
        }
        post(type, alerting(title, text, null))
    }

    /** Takes back what is no longer true. [true] are the types of the notices that still are. */
    fun keepAlerts(stillTrue: Set<String>) {
        for (type in STANDING) if (type !in stillTrue) manager?.cancel(type, ID)
    }

    fun clearAlerts() {
        for (type in STANDING + listOf("switched", STOPPED)) manager?.cancel(type, ID)
    }

    /**
     * For the next recording only. Until then the word that a recording ended by itself stays, also
     * when the app opens or takes the recording in, because the app says why for a few seconds
     * only, and not at all when it was not there.
     */
    fun clearEnded() {
        manager?.cancel(ENDED, ID)
    }

    /** The app has the recording that a person finished, and somebody sees the app. */
    fun clearFinished() {
        manager?.cancel(FINISHED, ID)
    }

    /** The recorder is gone and may not start again by itself. Tapping opens the app, which does. */
    fun stopped(session: String) = post(
        STOPPED,
        alerting(
            R.string.ieum_voice_open_app,
            texts.getString(R.string.ieum_voice_open_app_text),
            session,
        ),
    )

    /** The recording ended and no screen saw it. */
    fun ended(reason: String) {
        val (title, text) = when (reason) {
            "disk" -> said(R.string.ieum_voice_ended_disk, R.string.ieum_voice_ended_disk_text)
            "person" -> said(R.string.ieum_voice_ended, R.string.ieum_voice_ended_text)
            // The system ended it, or the recorder gave up: nobody finished it.
            else -> said(R.string.ieum_voice_open_app, R.string.ieum_voice_ended_disk_text)
        }
        post(if (reason == "person") FINISHED else ENDED, alerting(title, text, null))
    }

    private fun said(title: Int, text: Int) = title to texts.getString(text)

    private fun alerting(title: Int, text: String, resume: String?): Notification =
        Notification.Builder(context, ALERTS)
            .setSmallIcon(R.drawable.ieum_ic_voice)
            .setContentTitle(texts.getString(title))
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setContentIntent(openApp(resume))
            .setCategory(Notification.CATEGORY_STATUS)
            .setAutoCancel(true)
            .build()

    private fun post(tag: String?, notification: Notification) {
        try {
            manager?.notify(tag, ID, notification)
        } catch (_: SecurityException) {
            // Notifications are not allowed. Recording goes on without them.
        }
    }

    private fun openApp(resume: String?): PendingIntent? {
        val intent = if (resume != null) {
            Intent(context, ResumeActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(ResumeActivity.SESSION, resume)
        } else {
            context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getActivity(context, 0, intent, flags)
    }

    private fun service(action: String): PendingIntent = PendingIntent.getService(
        context,
        0,
        Intent(context, VoiceRecorderService::class.java).setAction(action),
        PendingIntent.FLAG_IMMUTABLE,
    )

    /** `1:02:03`, as the screen counts. */
    private fun clock(ms: Long): String {
        val s = ms / 1000
        return if (s >= 3600) String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
        else String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60)
    }

    /** "1 hour, 2 minutes" in the language of [texts]. */
    private fun inWords(ms: Long): String {
        val minutes = maxOf(1, ms / 60_000)
        val parts = listOf(minutes / 60 to MeasureUnit.HOUR, minutes % 60 to MeasureUnit.MINUTE)
            .filter { it.first > 0 }
            .map { Measure(it.first, it.second) }
        val locale = texts.resources.configuration.locales[0]
        return MeasureFormat.getInstance(locale, MeasureFormat.FormatWidth.WIDE)
            .formatMeasures(*parts.toTypedArray())
    }

    companion object {
        /** Texts in the language the app is set to, which need not be the phone's. */
        fun texts(context: Context, language: String?): Context {
            // One the app has no texts in, such as "auto" (the language a note is spoken in, sent
            // by mistake), leaves the phone's instead of falling to the English of values/.
            val locale = language?.takeIf { it.isNotBlank() }?.let(Locale::forLanguageTag)
            if (locale == null || locale.language !in LANGUAGES) return context
            val configuration = Configuration(context.resources.configuration)
            configuration.setLocale(locale)
            return context.createConfigurationContext(configuration)
        }

        /** The languages with a values-<qualifier>/ieum_voice.xml, English being values/. Android
         *  has called Hebrew and Indonesian iw and in. */
        internal val LANGUAGES = setOf(
            "en", "ko", "zh", "ja", "fr", "de", "es", "pt", "it", "nl", "pl", "cs", "ru", "tr", "vi",
            "id", "in", "ms", "th", "hi", "ar", "he", "iw",
        )

        const val ID = 0x7601
        private const val RECORDING = "voice-recording"
        private const val ALERTS = "voice-alerts"
        private const val STOPPED = "stopped"

        /** A person finished it, and the app has only to take it in. */
        private const val FINISHED = "finished"

        /** It ended by itself. */
        private const val ENDED = "ended"

        /** Notices the core lists in its status for as long as they are true. */
        private val STANDING = listOf(
            "ask-after-break", "not-recording", "no-microphone", "microphone-not-allowed",
            "open-app", "no-sound", "no-speech", "paused-long", "disk-low", "cannot-write",
        )
    }
}
