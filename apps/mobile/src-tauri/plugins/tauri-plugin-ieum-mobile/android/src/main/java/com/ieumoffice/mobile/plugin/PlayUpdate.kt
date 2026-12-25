package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.util.Log
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.UpdateAvailability

/**
 * Google Play in-app updates. The app sends nothing over the network itself: the Play library asks
 * the Play Store app on the device. A build Play did not install (debug, sideloaded APK) or a
 * device without Play answers "unknown".
 */
internal object PlayUpdate {
    private const val LOG_TAG = "IeumPlayUpdate"

    /** Calls back once with "available", "none", or "unknown", and the offered version code. */
    fun status(activity: Activity, done: (String, Int?) -> Unit) {
        val manager = try {
            AppUpdateManagerFactory.create(activity)
        } catch (err: Exception) {
            Log.w(LOG_TAG, "status: no update manager (${err.javaClass.simpleName})")
            done("unknown", null)
            return
        }
        manager.appUpdateInfo
            .addOnSuccessListener { info ->
                val state = when (info.updateAvailability()) {
                    UpdateAvailability.UPDATE_AVAILABLE,
                    UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS ->
                        if (info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) "available" else "unknown"
                    UpdateAvailability.UPDATE_NOT_AVAILABLE -> "none"
                    else -> "unknown"
                }
                done(state, if (state == "available") info.availableVersionCode() else null)
            }
            .addOnFailureListener { err ->
                Log.w(LOG_TAG, "status: ${err.javaClass.simpleName}")
                done("unknown", null)
            }
    }

    /**
     * Shows Play's full-screen update for this app. Calls back with null once Play's screen is up,
     * or with the reason it could not start.
     */
    fun start(activity: Activity, done: (String?) -> Unit) {
        val manager = try {
            AppUpdateManagerFactory.create(activity)
        } catch (err: Exception) {
            done("no update manager")
            return
        }
        manager.appUpdateInfo
            .addOnSuccessListener { info ->
                val ready = info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE ||
                    info.updateAvailability() ==
                    UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
                if (!ready || !info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) {
                    done("no update to start")
                    return@addOnSuccessListener
                }
                activity.runOnUiThread {
                    try {
                        // Play's own screen downloads, installs, and restarts the app.
                        manager.startUpdateFlow(
                            info,
                            activity,
                            AppUpdateOptions.defaultOptions(AppUpdateType.IMMEDIATE),
                        )
                        done(null)
                    } catch (err: Exception) {
                        Log.w(LOG_TAG, "start: ${err.javaClass.simpleName}")
                        done("could not start")
                    }
                }
            }
            .addOnFailureListener { err ->
                Log.w(LOG_TAG, "start: ${err.javaClass.simpleName}")
                done("play unavailable")
            }
    }
}
