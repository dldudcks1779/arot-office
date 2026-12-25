package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle

/**
 * Transparent trampoline Activity for the Android static app-icon Scan shortcut.
 *
 * Android launchers start static shortcuts with `FLAG_ACTIVITY_NEW_TASK | FLAG_ACTIVITY_CLEAR_TASK`.
 * If the shortcut targeted `MainActivity` directly, `CLEAR_TASK` would destroy the existing
 * WebView and any open document. Because this Activity declares an empty `taskAffinity` and
 * `noHistory="true"`, the launcher's `CLEAR_TASK` stays isolated to this ephemeral task while
 * we forward the scan action to `MainActivity` (`launchMode="singleTask"`) using only
 * `FLAG_ACTIVITY_NEW_TASK`, preserving the live WebView and open document.
 */
class ScanShortcutActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (isScanShortcutAction(intent)) {
            val forward = Intent(IeumFilePlugin.ACTION_SCAN_SHORTCUT).apply {
                setClassName(packageName, MAIN_ACTIVITY_CLASS)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(forward)
        }
        finish()
        suppressTransitionAnimation()
    }

    private fun isScanShortcutAction(incoming: Intent?): Boolean {
        val action = incoming?.action ?: return false
        if (action == IeumFilePlugin.ACTION_SCAN_SHORTCUT) return true
        val data = incoming.data ?: return false
        return action == Intent.ACTION_VIEW && data.scheme == "ieumoffice" && data.host == "scan"
    }

    private fun suppressTransitionAnimation() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, 0, 0)
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0)
        } else {
            @Suppress("DEPRECATION")
            overridePendingTransition(0, 0)
        }
    }

    private companion object {
        const val MAIN_ACTIVITY_CLASS = "com.ieumoffice.mobile.MainActivity"
    }
}
