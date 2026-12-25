package com.ieumoffice.mobile.plugin

import android.content.ContentResolver
import android.content.ContentUris
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject

/**
 * Whole-device document access (decision 0218): with "All files access" on Android 11+, the
 * media index lists every document on shared storage, and its locations open without a picker.
 * The permission is optional; without it the app keeps working through picked files and linked
 * folders.
 */
internal object DeviceDocs {
    /** Folders below the storage root that hold other apps' private files. */
    private val PRIVATE_PATH_PATTERNS = arrayOf("Android/data/%", "Android/obb/%")

    fun supported(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R

    fun granted(): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager()

    fun accessState(): JSObject = JSObject().apply {
        put("supported", supported())
        put("granted", granted())
    }

    /** A media index location (`content://media/...`). */
    fun isMediaUri(uri: Uri): Boolean =
        uri.scheme == ContentResolver.SCHEME_CONTENT && uri.authority == MediaStore.AUTHORITY

    /** Lower-case extensions made only of letters and digits; anything else is dropped. */
    fun cleanExts(exts: List<String>): List<String> =
        exts.map { it.trim().trimStart('.').lowercase() }
            .filter { ext -> ext.isNotEmpty() && ext.all { it in 'a'..'z' || it in '0'..'9' } }
            .distinct()

    /** True when a name or a path segment is hidden (starts with a dot). */
    private fun isHidden(name: String, relativePath: String?): Boolean {
        if (name.startsWith(".")) return true
        return relativePath?.split('/')?.any { it.startsWith(".") } ?: false
    }

    /**
     * Every document whose extension is in `exts`, newest first. Trashed and pending items, other
     * apps' private folders, and hidden files are skipped. Call off the main thread.
     */
    @RequiresApi(Build.VERSION_CODES.R)
    fun list(resolver: ContentResolver, exts: List<String>): JSArray {
        val out = JSArray()
        val wanted = cleanExts(exts)
        if (wanted.isEmpty()) return out
        val collection = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL)
        val projection = arrayOf(
            MediaStore.Files.FileColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_MODIFIED,
            MediaStore.MediaColumns.RELATIVE_PATH,
        )
        val nameClause = wanted.joinToString(" OR ") { "${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ?" }
        val pathColumn = MediaStore.MediaColumns.RELATIVE_PATH
        val selection = "($nameClause)" +
            " AND ${MediaStore.MediaColumns.IS_PENDING} = 0" +
            " AND ${MediaStore.MediaColumns.IS_TRASHED} = 0" +
            " AND ($pathColumn IS NULL OR ($pathColumn NOT LIKE ? AND $pathColumn NOT LIKE ?))"
        val args = wanted.map { "%.$it" }.toTypedArray() + PRIVATE_PATH_PATTERNS
        val sortOrder = "${MediaStore.MediaColumns.DATE_MODIFIED} DESC"
        resolver.query(collection, projection, selection, args, sortOrder)?.use { cursor ->
            val idCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns._ID)
            val nameCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
            val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
            val modifiedCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_MODIFIED)
            val pathCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.RELATIVE_PATH)
            while (cursor.moveToNext()) {
                val name = cursor.getString(nameCol) ?: continue
                if (name.isBlank()) continue
                val relativePath = if (cursor.isNull(pathCol)) null else cursor.getString(pathCol)
                if (isHidden(name, relativePath)) continue
                val ext = name.substringAfterLast('.', "").lowercase()
                if (ext !in wanted) continue
                val id = cursor.getLong(idCol)
                out.put(JSObject().apply {
                    put("uri", ContentUris.withAppendedId(collection, id).toString())
                    put("name", name)
                    if (!cursor.isNull(sizeCol)) put("sizeBytes", cursor.getLong(sizeCol))
                    // DATE_MODIFIED is in seconds.
                    if (!cursor.isNull(modifiedCol)) put("modifiedMs", cursor.getLong(modifiedCol) * 1000L)
                    if (!relativePath.isNullOrBlank()) put("relativePath", relativePath)
                })
            }
        }
        return out
    }

    /** True when the media index still has a visible entry at `uri`. */
    fun exists(resolver: ContentResolver, uri: Uri): Boolean = try {
        resolver.query(
            uri,
            arrayOf(MediaStore.MediaColumns.DISPLAY_NAME),
            null,
            null,
            null,
        )?.use { it.moveToFirst() } ?: false
    } catch (_: Exception) {
        false
    }
}
