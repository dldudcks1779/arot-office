package com.ieumoffice.mobile.plugin.voice;

/** The app's side: hears what the recorder tells. */
oneway interface IVoiceWatcher {
    /** One line of the recorder core: a status, a notice or the end. */
    void told(String line);
}
