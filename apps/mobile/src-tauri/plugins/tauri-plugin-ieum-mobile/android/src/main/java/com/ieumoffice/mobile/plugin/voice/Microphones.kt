package com.ieumoffice.mobile.plugin.voice

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import com.ieumoffice.mobile.plugin.R
import org.json.JSONArray
import org.json.JSONObject

/**
 * The microphones a recording can use. Bluetooth ones are left out: they give telephone quality
 * and only while a call-like connection is held open, which also takes over the headset's sound.
 */
internal object Microphones {
    /** The order in which Android itself prefers them. */
    private val TYPES = listOf(
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_USB_HEADSET,
        AudioDeviceInfo.TYPE_USB_DEVICE,
        AudioDeviceInfo.TYPE_BUILTIN_MIC,
    )

    /** Best first. A phone lists its own microphones one by one; here they are one. */
    private fun present(context: Context): List<AudioDeviceInfo> {
        val manager = context.getSystemService(AudioManager::class.java) ?: return emptyList()
        return manager.getDevices(AudioManager.GET_DEVICES_INPUTS)
            .filter { it.type in TYPES }
            .sortedBy { TYPES.indexOf(it.type) }
            .distinctBy(::id)
    }

    fun find(context: Context, id: String): AudioDeviceInfo? =
        present(context).firstOrNull { id(it) == id }

    /** What a recording uses when the person has not chosen one. */
    fun best(context: Context): String? = present(context).firstOrNull()?.let(::id)

    fun list(context: Context, texts: Context): JSONArray =
        JSONArray(present(context).map { describe(it, texts) })

    fun describe(device: AudioDeviceInfo, texts: Context): JSONObject {
        val name = when (device.type) {
            AudioDeviceInfo.TYPE_BUILTIN_MIC -> texts.getString(R.string.ieum_voice_mic_phone)
            AudioDeviceInfo.TYPE_WIRED_HEADSET -> texts.getString(R.string.ieum_voice_mic_headset)
            else -> device.productName?.toString()?.takeIf { it.isNotBlank() }
                ?: texts.getString(R.string.ieum_voice_mic_usb)
        }
        return JSONObject().put("id", id(device)).put("name", name)
    }

    /** Android's own device numbers change each time a device is plugged in. */
    private fun id(device: AudioDeviceInfo): String =
        if (device.type == AudioDeviceInfo.TYPE_BUILTIN_MIC) "phone"
        else "${device.type}:${device.productName}"
}
