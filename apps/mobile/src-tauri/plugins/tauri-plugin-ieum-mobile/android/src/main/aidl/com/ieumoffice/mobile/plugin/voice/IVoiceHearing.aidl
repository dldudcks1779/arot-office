package com.ieumoffice.mobile.plugin.voice;

import com.ieumoffice.mobile.plugin.voice.IVoiceWatcher;

/** What the app's process asks of the one that writes notes down. */
interface IVoiceHearing {
    /** What is being written down and fetched now, as JSON. */
    String report();
    /** Ends one note, or everything when the session is empty. */
    void stop(String session);
    boolean removeModels();
    /** Is told whenever the report has changed, with an empty line. */
    void watch(IVoiceWatcher watcher);
}
