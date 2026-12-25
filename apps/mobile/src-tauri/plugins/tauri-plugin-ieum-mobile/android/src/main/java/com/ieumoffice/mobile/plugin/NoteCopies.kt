package com.ieumoffice.mobile.plugin

import java.io.File

/**
 * Voice notes are copied to `voice/open` in the app's data and not to its cache, which the system may
 * empty: for a moment such a copy is the only place where all of a note is. Nothing else in the data may
 * be written over by a document, or written into one. `NOTE_COPIES` in `src/fs.rs` is the same rule.
 */
internal object NoteCopies {
    private const val FOLDER = "voice/open"
    private const val EXTENSION = "voicenote"

    /** The file at [path] when it lies right in that folder, or null. */
    fun file(path: String, dataDir: File): File? {
        val file = File(path).canonicalFile
        val isCopy = file.parentFile == File(dataDir, FOLDER).canonicalFile && file.extension == EXTENSION
        return file.takeIf { isCopy }
    }
}
