package com.ieumoffice.mobile.plugin

import app.tauri.annotation.InvokeArg

/**
 * Initial capture settings forwarded to the Android book camera screen.
 * Field names match the camelCase JSON contract in `tauri-plugin-ieum-mobile/src/scan.rs`.
 */
@InvokeArg
class BookCameraSettingsArgs {
    var layout: String = "spread"
    var captureMode: String = "page-turn"
    var intervalSec: Int = 5
    var fingerRemoval: Boolean = true
    var spreadOrder: String = "left-first"
    var flash: Boolean = false
}

/**
 * Arguments for `IeumScanPlugin.launchBookCamera`.
 */
@InvokeArg
class LaunchBookCameraArgs {
    var draftId: String = ""
    var incomingDir: String = ""
    var settings: BookCameraSettingsArgs? = null
}
