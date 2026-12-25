package com.ieumoffice.mobile.plugin.voice

import android.content.ContentResolver
import android.net.Uri
import java.io.File
import java.io.InputStream
import java.io.OutputStream

/**
 * One copy of a picked file into the app's cache, which can be stopped at any time. The file comes out
 * of another app, which may fail in any way there is.
 */
internal class SoundCopy {
    @Volatile private var stopped = false
    @Volatile private var input: InputStream? = null

    /** Also wakes it when it waits for a file that comes over the network. */
    fun stop() {
        stopped = true
        close(input)
    }

    /**
     * `{"ok":bytes}`, or `why`: stopped, gone (it cannot be read), disk (less than [spare] bytes would be
     * free, or they cannot be written). Then nothing is left at [to].
     */
    fun run(resolver: ContentResolver, uri: Uri, to: File, spare: Long): String {
        val from = try {
            resolver.openInputStream(uri)
        } catch (_: Exception) {
            null
        }
        input = from
        val why = when {
            stopped -> "stopped"
            from == null -> "gone"
            else -> pour(from, to, spare)
        }
        close(from)
        if (why == null) return """{"ok":${to.length()}}"""
        to.delete()
        return """{"why":"$why"}"""
    }

    /** Null when all of it is there. */
    private fun pour(from: InputStream, to: File, spare: Long): String? {
        val out: OutputStream = try {
            to.outputStream()
        } catch (_: Exception) {
            return "disk"
        }
        try {
            val piece = ByteArray(PIECE)
            while (true) {
                // Others write as well, a recording among them.
                if (to.usableSpace < spare + PIECE) return "disk"
                val n = try {
                    from.read(piece)
                } catch (_: Exception) {
                    return if (stopped) "stopped" else "gone"
                }
                if (stopped) return "stopped"
                if (n < 0) return null
                try {
                    out.write(piece, 0, n)
                } catch (_: Exception) {
                    return "disk"
                }
            }
        } finally {
            close(out)
        }
    }

    private fun close(what: AutoCloseable?) {
        try {
            what?.close()
        } catch (_: Exception) {
            // Nothing can be done about it, and nothing depends on it.
        }
    }

    private companion object {
        const val PIECE = 1 shl 18
    }
}
