package com.ieumoffice.mobile.plugin.voice

import android.content.Context
import android.net.ConnectivityManager
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Fetches the models that are missing, on a thread of its own. What has come stays in `<file>.part`
 * and is gone on with, after a break of the network as well as days later.
 */
internal class ModelFetch(
    private val context: Context,
    wifiOnly: Boolean,
    /** Something in [bytes], [have] or [waiting] is new. */
    private val changed: () -> Unit,
    /** Null: everything is there. Otherwise `stopped`, `no-wifi`, `no-network`, `disk` or `damaged`. */
    private val ended: (String?) -> Unit,
) {
    @Volatile var bytes = 0L
        private set
    @Volatile var have = 0L
        private set

    /** `wifi` or `network` while there is none. */
    @Volatile var waiting: String? = null
        private set

    /** Not over a connection that is paid by the amount. */
    @Volatile private var wifiOnly = wifiOnly

    /** What may be used is another thing than a moment ago. */
    @Volatile private var turned = false
    @Volatile private var stopped = false
    @Volatile private var connection: HttpURLConnection? = null
    private val network = context.getSystemService(ConnectivityManager::class.java)
    @Volatile private var lastCame = SystemClock.elapsedRealtime()

    /** Which place of the model named [placeOf] is asked: the first, or the copy when it did not answer. */
    private var place = 0
    private var placeOf: String? = null
    /** Of the model named [tally]: whether what is there now went on from bytes that were there before. */
    private var tally: String? = null
    private var wentOn = false

    private class Ended(val why: String) : Exception()

    fun start() {
        val before = newest
        newest = thread(name = "voice-models") {
            val why = try {
                // Two must never write into one file. It was told to stop.
                before?.join()
                all()
                null
            } catch (e: Ended) {
                e.why
            }
            ended(why)
        }
    }

    /** The person has answered anew. Holds at once, also in the middle of a file. */
    fun use(wifiOnly: Boolean) {
        lastCame = SystemClock.elapsedRealtime()
        if (this.wifiOnly == wifiOnly) return
        this.wifiOnly = wifiOnly
        turned = true
        if (wifiOnly && missing() != null) connection?.disconnect()
    }

    /** [ended] may still come, some seconds later. */
    fun stop() {
        stopped = true
        connection?.disconnect()
    }

    private fun all() {
        HearCore.fetchBegins()
        while (true) {
            val models = JSONObject(HearCore.now()).getJSONObject("models")
            bytes = models.getLong("bytes")
            have = models.getLong("have")
            changed()
            val model = models.getJSONArray("missing").optJSONObject(0) ?: return
            if (File(model.getString("part")).parentFile!!.usableSpace < bytes - have + ROOM) {
                throw Ended("disk")
            }
            val file = model.getString("file")
            if (tally != file) {
                tally = file
                wentOn = model.getLong("have") > 0
            }
            val whole = model.getLong("bytes")
            if (model.getLong("have") < whole && !come(model, whole)) continue
            // The core counts, for each model as on a computer, and says what comes next.
            val next = HearCore.accept(file, wentOn)
            wentOn = false
            when (next) {
                TAKEN, AGAIN -> {}
                NEXT -> place += 1
                UNWRITTEN -> throw Ended("disk")
                else -> throw Ended("damaged")
            }
        }
    }

    /** True when the whole file is there. False when it broke off; it goes on at the next call. */
    private fun come(model: JSONObject, whole: Long): Boolean {
        waitForNetwork()
        val part = File(model.getString("part"))
        var at = part.length()
        val from = have - at
        val places = listOf(model.getString("url"), model.optString("mirror")).filter { it.isNotEmpty() }
        if (placeOf != model.getString("file")) {
            placeOf = model.getString("file")
            place = 0
        }
        val connection = URL(places[place % places.size]).openConnection() as HttpURLConnection
        try {
            this.connection = connection
            if (stopped) throw Ended("stopped")
            connection.connectTimeout = PATIENCE_MS
            connection.readTimeout = PATIENCE_MS
            connection.setRequestProperty("Accept-Encoding", "identity")
            // The system's own name for itself tells which phone it is.
            connection.setRequestProperty("User-Agent", "IeumOffice")
            if (at > 0) connection.setRequestProperty("Range", "bytes=$at-")
            val begun = connection.responseCode == HttpURLConnection.HTTP_PARTIAL &&
                connection.getHeaderField("Content-Range").orEmpty().startsWith("bytes $at-")
            // A server that gives the whole file leaves nothing going on from before.
            wentOn = begun && (wentOn || at > 0)
            if (!begun) {
                if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                    throw IOException("HTTP ${connection.responseCode}")
                }
                at = 0
            }
            FileOutputStream(part, begun).use { to ->
                connection.inputStream.use { sound ->
                    val some = ByteArray(1 shl 16)
                    var told = at
                    while (at < whole) {
                        val n = sound.read(some)
                        if (n < 0) break
                        write(to, some, n)
                        at += n
                        have = from + at
                        lastCame = SystemClock.elapsedRealtime()
                        if (stopped) throw Ended("stopped")
                        if (at - told < TELL && !turned) continue
                        told = at
                        turned = false
                        changed()
                        if (missing() != null) return false
                    }
                }
            }
            if (at < whole) brokeOff(places.size)
            return at >= whole
        } catch (e: IOException) {
            if (stopped) throw Ended("stopped")
            if (turned) return false
            // Never more than its kind: the message can name a server or a file.
            Log.w(LOG_TAG, "fetching broke off: ${e.javaClass.simpleName}")
            brokeOff(places.size)
            return false
        } finally {
            this.connection = null
            connection.disconnect()
        }
    }

    /**
     * The place did not give the file, as on a computer (`packages/speech/src/store.ts`): the next one
     * is asked at once and goes on in the same part. Only when each was asked is there a pause.
     */
    private fun brokeOff(places: Int) {
        place = (place + 1) % places
        if (place == 0) pause("network")
    }

    private fun write(to: FileOutputStream, some: ByteArray, count: Int) {
        try {
            to.write(some, 0, count)
        } catch (_: IOException) {
            throw Ended("disk")
        }
    }

    /** What there is none of, or null when fetching may go on. */
    private fun missing(): String? = when {
        network?.activeNetwork == null -> "network"
        wifiOnly && network.isActiveNetworkMetered -> "wifi"
        else -> null
    }

    private fun waitForNetwork() {
        while (true) {
            turned = false
            val what = missing() ?: break
            pause(what)
        }
        if (waiting != null) {
            waiting = null
            changed()
        }
    }

    /** Waits a moment, but not for ever: the person can ask again, and what came stays. */
    private fun pause(what: String) {
        if (waiting != what) {
            waiting = what
            changed()
        }
        if (SystemClock.elapsedRealtime() - lastCame > GIVE_UP_MS) throw Ended("no-$what")
        for (i in 0 until PAUSE_MS / STEP_MS) {
            if (stopped) throw Ended("stopped")
            if (turned) return
            Thread.sleep(STEP_MS)
        }
    }

    private companion object {
        const val LOG_TAG = "IeumVoice"
        const val PATIENCE_MS = 20_000
        const val PAUSE_MS = 3_000L
        const val STEP_MS = 200L
        const val GIVE_UP_MS = 10 * 60_000L

        /** Told anew after this many bytes. */
        const val TELL = 2_000_000L

        /** Space that stays free beside the models: with less than 400 MB a recording warns, and with 200 it ends. */
        const val ROOM = 500_000_000L
        /** What [HearCore.accept] says. */
        const val TAKEN = 0
        const val NEXT = 1
        const val UNWRITTEN = 2
        const val AGAIN = 3

        /** The thread of the last one, which may outlive the service that began it. */
        @Volatile private var newest: Thread? = null
    }
}
