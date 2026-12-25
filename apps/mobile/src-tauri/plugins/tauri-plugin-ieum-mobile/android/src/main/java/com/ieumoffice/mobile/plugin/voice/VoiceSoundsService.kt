package com.ieumoffice.mobile.plugin.voice

import android.app.Service
import android.content.Intent
import android.os.IBinder
import java.util.concurrent.ConcurrentHashMap

/**
 * Opens sound files that came from elsewhere, and gives the player stretches of them. It runs in
 * `:hearing`, away from the app and from the recorder, and lives only while the app is bound to it.
 */
class VoiceSoundsService : Service() {
    /** The folders that are being read. */
    private val reading = ConcurrentHashMap.newKeySet<String>()

    override fun onBind(intent: Intent?): IBinder = object : IVoiceSounds.Stub() {
        override fun prepare(folder: String): String {
            reading.add(folder)
            try {
                return SoundsCore.prepare(folder)
            } finally {
                reading.remove(folder)
            }
        }
        override fun progress(): String = SoundsCore.progress()
        override fun stop(folder: String) = SoundsCore.stop(folder)
        override fun play(data: String, what: String, to: String): String =
            SoundsCore.play(data, what, to)
    }

    override fun onDestroy() {
        // The app is gone, and nobody waits for it any more. The process may live on for a note that is
        // written down.
        reading.forEach(SoundsCore::stop)
        SoundsCore.close()
        super.onDestroy()
    }
}
