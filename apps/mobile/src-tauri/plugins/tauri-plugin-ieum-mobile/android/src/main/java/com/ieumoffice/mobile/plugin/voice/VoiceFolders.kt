package com.ieumoffice.mobile.plugin.voice

import android.content.Context
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException

/** Session folders. Only an id ever crosses a border, never a path. */
internal object VoiceFolders {
    private val ID = Regex("[A-Za-z0-9-]{1,64}")

    fun isId(session: String?): Boolean = session != null && ID.matches(session)

    /** `voice/sessions/<id>` in the app's private data, the place `app_data_dir()` names in Rust. */
    fun of(context: Context, session: String): File {
        require(isId(session)) { "not a session id" }
        return File(context.dataDir, "voice/sessions/$session")
    }

    /**
     * Whether the recording was ended properly. Only its own word for that counts: one that cannot
     * be read may still go on. Reads a file.
     */
    fun isFinished(context: Context, session: String): Boolean = try {
        val told = File(of(context, session), "session.json").readText()
        JSONObject(told).optString("state") == "finished"
    } catch (_: IOException) {
        false
    } catch (_: JSONException) {
        false
    }
}
