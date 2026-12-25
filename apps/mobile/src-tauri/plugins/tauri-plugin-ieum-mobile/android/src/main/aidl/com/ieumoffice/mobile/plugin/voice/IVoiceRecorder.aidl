package com.ieumoffice.mobile.plugin.voice;

import com.ieumoffice.mobile.plugin.voice.IVoiceWatcher;

/** What the app's process asks of the recorder in its own process. */
interface IVoiceRecorder {
    /** `{"session":…,"status":…}`: the recording there is now, or nulls. */
    String report();
    /** Takes one of the core's events as JSON. */
    void send(String event);
    void watch(IVoiceWatcher watcher);
    /** Whether the app is in front. Forgotten when its process ends. */
    void front(boolean inFront);
}
