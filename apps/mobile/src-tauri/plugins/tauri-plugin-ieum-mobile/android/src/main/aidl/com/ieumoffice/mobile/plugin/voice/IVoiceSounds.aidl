package com.ieumoffice.mobile.plugin.voice;

/**
 * What the app's process asks of the one that opens sound files. Answers are JSON
 * (`voice/src/sounds.rs`): `ok`, or `why` with the word that says what went wrong.
 */
interface IVoiceSounds {
    /** Takes the picked file of a work folder into its note. Lasts as long as reading the sound does. */
    String prepare(String folder);
    /** How far that is. */
    String progress();
    /** Ends that for one folder, also when it has not begun yet. */
    void stop(String folder);
    /** Writes a stretch of a sound as a WAV file. */
    String play(String data, String what, String to);
}
