package com.ieumoffice.mobile.plugin.voice

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.DeadObjectException
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.RemoteException
import android.util.Log
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** No answer came. [ended]: the process ended over the question; otherwise it never came. */
internal class NoAnswer(val ended: Boolean) : Exception()

/**
 * The app's end of [VoiceSoundsService]. The service is there while it is used, and a little longer
 * because a player asks again and again.
 */
internal class SoundsLink(private val context: Context) {
    private val main = Handler(Looper.getMainLooper())
    private val lock = Any()
    private var users = 0
    private var bound: Bound? = null
    private val leave = Runnable { synchronized(lock) { if (users == 0) unbind() } }

    private class Bound : ServiceConnection {
        val service = CompletableFuture<IVoiceSounds>()

        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            service.complete(IVoiceSounds.Stub.asInterface(binder))
        }

        override fun onServiceDisconnected(name: ComponentName?) = Unit

        /** Its process ended since. The system makes another one, but this one's answer is here. */
        fun isOver(): Boolean = service.getNow(null)?.asBinder()?.isBinderAlive == false
    }

    private fun unbind() {
        bound?.let(context::unbindService)
        bound = null
    }

    /**
     * Asks and waits for the answer. Not for the main thread, which brings the connection.
     *
     * @throws NoAnswer
     */
    fun <T> ask(question: (IVoiceSounds) -> T): T {
        val mine = synchronized(lock) {
            users++
            main.removeCallbacks(leave)
            if (bound?.isOver() == true) unbind()
            bound ?: Bound().also {
                bound = it
                val intent = Intent(context, VoiceSoundsService::class.java)
                context.bindService(intent, it, Context.BIND_AUTO_CREATE)
            }
        }
        var lost = true
        try {
            val answer = question(mine.service.get(COMING_MS, TimeUnit.MILLISECONDS))
            lost = false
            return answer
        } catch (_: DeadObjectException) {
            Log.w(LOG_TAG, "the process that opens sound files ended")
            throw NoAnswer(ended = true)
        } catch (e: RemoteException) {
            Log.w(LOG_TAG, "the process that opens sound files cannot be asked: ${e.javaClass.simpleName}")
            throw NoAnswer(ended = false)
        } catch (_: TimeoutException) {
            Log.w(LOG_TAG, "the process that opens sound files did not come")
            throw NoAnswer(ended = false)
        } finally {
            synchronized(lock) {
                // The next one gets a new process.
                if (lost && bound === mine) unbind()
                if (--users == 0) main.postDelayed(leave, IDLE_MS)
            }
        }
    }

    /** Asks only when somebody else is asking already. */
    fun <T> askAlongside(question: (IVoiceSounds) -> T): T? {
        val service = synchronized(lock) { bound?.service?.takeIf { users > 0 } } ?: return null
        return try {
            service.getNow(null)?.let(question)
        } catch (_: RemoteException) {
            null
        }
    }

    private companion object {
        const val LOG_TAG = "IeumVoice"
        const val COMING_MS = 15_000L
        const val IDLE_MS = 60_000L
    }
}
