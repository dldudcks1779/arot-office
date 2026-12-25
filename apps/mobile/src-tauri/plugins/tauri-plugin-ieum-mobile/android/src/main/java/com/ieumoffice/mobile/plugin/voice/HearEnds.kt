package com.ieumoffice.mobile.plugin.voice

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.IOException

/**
 * How notes ended that were being written down, kept until the app has asked. The app's process may
 * not be there when one ends, and then it must still learn that a person stopped it: such a note does
 * not go on by itself.
 */
internal class HearEnds(context: Context) {
    private val folder = File(context.dataDir, "voice/ended")

    fun put(line: JSONObject) {
        try {
            folder.mkdirs()
            val name = "${System.currentTimeMillis()}-${System.nanoTime()}"
            val half = File(folder, "$name.part")
            half.writeText(line.toString())
            half.renameTo(File(folder, "$name.json"))
        } catch (_: IOException) {
            // No space: the app then sees a note that is not finished, which is what it is.
        }
    }

    /** Those nobody has asked for yet, oldest first. */
    fun peek(): List<JSONObject> = read(delete = false)

    /** Called in the app's process. Oldest first; each is given once. */
    fun take(): List<JSONObject> = read(delete = true)

    private fun read(delete: Boolean): List<JSONObject> {
        val files = folder.listFiles { file -> file.extension == "json" }.orEmpty()
        return files.sortedBy(File::getName).mapNotNull { file ->
            val line = runCatching { JSONObject(file.readText()) }.getOrNull()
            if (delete) file.delete()
            line
        }
    }
}
