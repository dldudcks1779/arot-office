package com.ieumoffice.mobile.plugin

import android.content.ClipData
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap

/**
 * Pictures from the Android photo picker, handed to the web view as copies.
 *
 * The web view notes a picked file's modified time and refuses to read it
 * (NotReadableError) once that time differs. What the photo picker opens
 * reports a new time now and then although nobody changed the picture, so
 * picked photos failed at random (Galaxy S21, Android 15, WebView 153). A copy
 * in the app's cache keeps its time. Passing the picker's own descriptor on
 * through this provider does not help: the time comes from the open file.
 *
 * MainActivity.onActivityResult calls `stable` on every result (put there by
 * scripts/apply-native-config.mjs). Only photo picker addresses are changed;
 * documents from the file picker keep theirs.
 */
object PickedPictures {
    internal class Entry(val source: Uri, val name: String, val size: Long?, val mime: String?)

    internal val entries = ConcurrentHashMap<String, Entry>()

    private fun isPickerUri(uri: Uri): Boolean =
        uri.scheme == "content" && uri.authority == "media" &&
            uri.pathSegments.firstOrNull()?.startsWith("picker") == true

    @JvmStatic
    fun stable(context: Context, data: Intent?): Intent? {
        if (data == null) return null
        val single = data.data
        val clip = data.clipData
        val clipUris = clip?.let { c -> (0 until c.itemCount).map { c.getItemAt(it).uri } }.orEmpty()
        if ((clipUris + single).none { it != null && isPickerUri(it) }) return data

        val made = HashMap<Uri, Uri>()
        fun wrap(uri: Uri): Uri = if (isPickerUri(uri)) made.getOrPut(uri) { add(context, uri) } else uri
        val result = Intent(data)
        if (single != null) result.setDataAndType(wrap(single), data.type)
        if (clip != null) {
            val items = (0 until clip.itemCount).map { i ->
                val item = clip.getItemAt(i)
                item.uri?.let { ClipData.Item(wrap(it)) } ?: item
            }
            val copy = ClipData(clip.description, items.first())
            items.drop(1).forEach(copy::addItem)
            result.clipData = copy
        }
        return result
    }

    private fun add(context: Context, source: Uri): Uri {
        var name: String? = null
        var size: Long? = null
        try {
            context.contentResolver.query(source, null, null, null, null)?.use { row ->
                if (row.moveToFirst()) {
                    val nameAt = row.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeAt = row.getColumnIndex(OpenableColumns.SIZE)
                    if (nameAt >= 0) name = row.getString(nameAt)
                    if (sizeAt >= 0 && !row.isNull(sizeAt)) size = row.getLong(sizeAt)
                }
            }
        } catch (_: RuntimeException) {
            // the picture is still readable without its name and size
        }
        val mime = context.contentResolver.getType(source)
        val shown = name ?: source.lastPathSegment ?: "picture"
        val id = java.util.UUID.randomUUID().toString()
        entries[id] = Entry(source, shown, size, mime)
        return Uri.Builder().scheme("content").authority("${context.packageName}.picked")
            .appendPath(id).appendPath(shown).build()
    }
}

/** Serves the copies of PickedPictures inside the app only (not exported). */
class PickedPictureProvider : ContentProvider() {
    private lateinit var directory: File

    override fun onCreate(): Boolean {
        // runs once per process: copies of an earlier process have no address any more
        val root = File(context!!.cacheDir, "picked-pictures")
        directory = File(root, java.util.UUID.randomUUID().toString())
        val kept = directory.name
        Thread { root.listFiles()?.filter { it.name != kept }?.forEach { it.deleteRecursively() } }.start()
        return true
    }

    private fun entry(uri: Uri): Pair<String, PickedPictures.Entry> {
        val id = uri.pathSegments.firstOrNull()
        val found = id?.let { PickedPictures.entries[it] } ?: throw FileNotFoundException(uri.toString())
        return id to found
    }

    /** The copy, made the first time the picture is opened (on a binder thread, not the screen's). */
    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        val (id, picked) = entry(uri)
        val copy = File(directory, id)
        synchronized(picked) {
            if (!copy.exists()) {
                directory.mkdirs()
                val part = File(directory, "$id.part")
                try {
                    val input = context!!.contentResolver.openInputStream(picked.source)
                        ?: throw FileNotFoundException(uri.toString())
                    input.use { from -> part.outputStream().use { to -> from.copyTo(to) } }
                    if (!part.renameTo(copy)) throw IOException("rename failed")
                } catch (error: Exception) {
                    part.delete()
                    throw FileNotFoundException(uri.toString()).apply { initCause(error) }
                }
            }
        }
        return ParcelFileDescriptor.open(copy, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun getType(uri: Uri): String? = entry(uri).second.mime

    override fun query(
        uri: Uri,
        projection: Array<String>?,
        selection: String?,
        selectionArgs: Array<String>?,
        sortOrder: String?,
    ): Cursor {
        val picked = entry(uri).second
        val columns = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        return MatrixCursor(columns, 1).apply {
            addRow(
                columns.map {
                    when (it) {
                        OpenableColumns.DISPLAY_NAME -> picked.name
                        OpenableColumns.SIZE -> picked.size
                        "mime_type" -> picked.mime
                        else -> null
                    }
                },
            )
        }
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?): Int = 0

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int = 0
}
