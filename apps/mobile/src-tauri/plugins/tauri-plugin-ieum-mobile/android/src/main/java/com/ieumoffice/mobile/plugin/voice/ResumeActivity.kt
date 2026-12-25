package com.ieumoffice.mobile.plugin.voice

import android.app.Activity
import android.os.Bundle

/**
 * What the notification "recording has stopped" opens: it notes that the person wants to go on, and
 * opens the app, which does ([RecorderLink.front]). Shows nothing itself. Told through the app's own
 * activity this would be lost when that has to be made anew, and other apps could tell it too.
 */
class ResumeActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        intent.getStringExtra(SESSION)?.let { RecorderLink.wantResume(this, it) }
        packageManager.getLaunchIntentForPackage(packageName)?.let(::startActivity)
        finish()
    }

    internal companion object {
        const val SESSION = "session"
    }
}
