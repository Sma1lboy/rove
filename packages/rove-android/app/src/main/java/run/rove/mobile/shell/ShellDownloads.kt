package run.rove.mobile.shell

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.URLUtil
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File

/**
 * Fetches what the page starts as a download by address, and keeps files in a private cache directory other apps read
 * through FileProvider. A file the page made itself arrives by `assets/shell/files.js` instead.
 */
object ShellDownloads {
    private val http = OkHttpClient()
    private const val MAX_AGE_MS = 60 * 60 * 1000L

    suspend fun fetch(url: String, userAgent: String?, cookie: String?, contentDisposition: String?, mimeType: String?): PageBytes? = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder().url(url).apply {
                if (!userAgent.isNullOrBlank()) header("User-Agent", userAgent)
                if (!cookie.isNullOrBlank()) header("Cookie", cookie)
            }.build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.takeIf { res.isSuccessful } ?: return@use null
                val type = res.header("Content-Type")?.substringBefore(';')?.trim()
                    ?.takeIf { it.isNotBlank() } ?: mimeType?.ifBlank { null } ?: "application/octet-stream"
                val guessed = URLUtil.guessFileName(url, contentDisposition ?: res.header("Content-Disposition"), type)
                PageBytes(body.bytes(), type, sanitizeFilename(guessed))
            }
        }.getOrNull()
    }

    fun keep(context: Context, bytes: ByteArray, filename: String): Uri? = runCatching {
        val dir = File(context.cacheDir, "downloads").apply { mkdirs() }
        pruneOld(dir)
        val file = File(dir, filename)
        file.writeBytes(bytes)
        FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    }.getOrNull()

    fun share(context: Context, uri: Uri, mime: String, filename: String) {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = mime.ifBlank { "*/*" }
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, filename)
            clipData = ClipData.newUri(context.contentResolver, filename, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        runCatching { context.startActivity(Intent.createChooser(send, filename).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    /** An empty file in the private cache for the camera app to write a photo into, as a FileProvider uri. */
    fun newCapture(context: Context): Uri {
        val dir = File(context.cacheDir, "captures").apply { mkdirs() }
        pruneOld(dir)
        val file = File(dir, "photo-${System.currentTimeMillis()}.jpg")
        return FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    }

    private fun pruneOld(dir: File) {
        val cutoff = System.currentTimeMillis() - MAX_AGE_MS
        dir.listFiles()?.forEach { if (it.isFile && it.lastModified() < cutoff) it.delete() }
    }

    fun sanitizeFilename(raw: String): String {
        val leaf = raw.substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("""[\u0000-\u001F\u007F<>:"|?*]"""), "_")
            .trim('.', ' ')
        return leaf.take(120).ifEmpty { "rove-export" }
    }
}
