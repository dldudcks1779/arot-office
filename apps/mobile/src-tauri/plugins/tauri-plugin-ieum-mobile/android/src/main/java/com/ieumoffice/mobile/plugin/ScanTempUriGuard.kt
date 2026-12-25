package com.ieumoffice.mobile.plugin

import android.net.Uri
import java.io.File

/**
 * Guards cleanup of temporary files returned by ML Kit Document Scanner.
 *
 * Only `file:` URIs whose canonical path resolves strictly inside this app's [cacheDir] or
 * [filesDir] may be deleted after copying; `content:` URIs and paths outside app-private storage
 * are never touched.
 */
internal object ScanTempUriGuard {
    fun isOwnedAppTempFileUri(
        scheme: String?,
        path: String?,
        cacheDir: File,
        filesDir: File,
    ): Boolean = resolveOwnedTempFile(scheme, path, cacheDir, filesDir) != null

    fun resolveOwnedTempFile(
        scheme: String?,
        path: String?,
        cacheDir: File,
        filesDir: File,
        exclude: File? = null,
    ): File? {
        if (!scheme.equals("file", ignoreCase = true) || path.isNullOrBlank()) {
            return null
        }
        return try {
            val target = File(path).canonicalFile
            val excluded = exclude?.canonicalFile
            if (excluded != null && target == excluded) {
                return null
            }
            if (isStrictlyInside(target, cacheDir) || isStrictlyInside(target, filesDir)) {
                target
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    fun deleteIfOwnedTempUri(
        uri: Uri?,
        cacheDir: File,
        filesDir: File,
        exclude: File? = null,
    ): Boolean {
        if (uri == null) return false
        val target = resolveOwnedTempFile(uri.scheme, uri.path, cacheDir, filesDir, exclude)
            ?: return false
        return try {
            target.isFile && target.delete()
        } catch (_: Exception) {
            false
        }
    }

    private fun isStrictlyInside(canonicalTarget: File, rootDir: File): Boolean {
        val canonicalRoot = rootDir.canonicalFile
        val rootPath = canonicalRoot.path
        val prefix = if (rootPath.endsWith(File.separator)) rootPath else rootPath + File.separator
        return canonicalTarget.path.startsWith(prefix)
    }
}
