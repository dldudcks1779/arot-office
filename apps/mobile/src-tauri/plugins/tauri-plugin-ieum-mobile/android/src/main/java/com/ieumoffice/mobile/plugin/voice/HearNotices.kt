package com.ieumoffice.mobile.plugin.voice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import com.ieumoffice.mobile.plugin.R
import org.json.JSONObject

/** The notifications of writing down: the one that stays meanwhile, and one when it ended unseen. */
internal class HearNotices(private val context: Context, language: String?) {
    private val texts = RecorderNotices.texts(context, language)
    private val manager = context.getSystemService(NotificationManager::class.java)

    init {
        val channel = NotificationChannel(
            CHANNEL,
            texts.getString(R.string.ieum_voice_channel_hearing),
            NotificationManager.IMPORTANCE_LOW,
        )
        channel.setShowBadge(false)
        manager?.createNotificationChannel(channel)
    }

    /** [report] is the service's, null before there is one. */
    fun ongoing(report: JSONObject?): Notification {
        val current = report?.optJSONObject("current")
        val fetch = report?.optJSONObject("fetch")
        val resting = report?.optBoolean("resting") == true
        val builder = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ieum_ic_voice)
            .setContentIntent(openApp())
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .addAction(
                Notification.Action.Builder(
                    null, texts.getString(R.string.ieum_voice_hearing_stop), stop(),
                ).build(),
            )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
        val title = if (fetch != null && current == null) R.string.ieum_voice_fetching else R.string.ieum_voice_hearing
        builder.setContentTitle(texts.getString(title))
        val step = current?.getString("step")
        val done = when {
            step == "alike" -> null
            current != null -> share(current.getLong("atMs"), current.getLong("durationMs"))
            fetch != null -> share(fetch.getLong("have"), fetch.getLong("bytes"))
            else -> null
        }
        if (done == null) builder.setProgress(0, 0, true) else builder.setProgress(100, done, false)
        val text = when {
            current != null && resting -> R.string.ieum_voice_hearing_resting
            step == "voices" || step == "alike" -> R.string.ieum_voice_hearing_voices
            current == null && fetch?.isNull("waiting") == false ->
                if (fetch.getString("waiting") == "wifi") R.string.ieum_voice_fetching_wifi
                else R.string.ieum_voice_fetching_network
            else -> null
        }
        if (text != null) builder.setContentText(texts.getString(text))
        return builder.build()
    }

    private fun share(part: Long, whole: Long): Int? =
        if (whole <= 0) null else (part * 100 / whole).toInt().coerceIn(0, 100)

    fun show(notification: Notification) = post(ID, notification)

    /** It ended and no screen saw it. A person who stopped it knows. Not [ofNote]: only the models came. */
    fun ended(why: String, ofNote: Boolean) {
        val text = when (why) {
            "done" -> if (ofNote) R.string.ieum_voice_heard_text else R.string.ieum_voice_fetched_text
            "stopped" -> return
            "hot" -> R.string.ieum_voice_hearing_hot
            "memory" -> R.string.ieum_voice_hearing_memory
            "disk" -> R.string.ieum_voice_hearing_disk
            "no-wifi", "no-network" -> R.string.ieum_voice_fetching_ended
            else -> if (ofNote) R.string.ieum_voice_hearing_ended_text else R.string.ieum_voice_fetching_ended
        }
        val title = when {
            why == "done" -> if (ofNote) R.string.ieum_voice_heard else R.string.ieum_voice_fetched
            ofNote -> R.string.ieum_voice_hearing_ended
            else -> R.string.ieum_voice_fetching_stopped
        }
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ieum_ic_voice)
            .setContentTitle(texts.getString(title))
            .setContentText(texts.getString(text))
            .setStyle(Notification.BigTextStyle().bigText(texts.getString(text)))
            .setContentIntent(openApp())
            .setAutoCancel(true)
            .build()
        post(ENDED, notification)
    }

    fun clear() = manager?.cancel(ENDED)

    fun over() = manager?.cancel(ID)

    private fun post(id: Int, notification: Notification) {
        try {
            manager?.notify(id, notification)
        } catch (_: SecurityException) {
            // Notifications are not allowed. Writing down goes on without them.
        }
    }

    private fun openApp(): PendingIntent? {
        val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE)
    }

    private fun stop(): PendingIntent = PendingIntent.getService(
        context,
        0,
        Intent(context, VoiceHearService::class.java).setAction(VoiceHearService.STOP),
        PendingIntent.FLAG_IMMUTABLE,
    )

    companion object {
        const val ID = 0x7602
        private const val ENDED = 0x7603
        private const val CHANNEL = "voice-hearing"
    }
}
