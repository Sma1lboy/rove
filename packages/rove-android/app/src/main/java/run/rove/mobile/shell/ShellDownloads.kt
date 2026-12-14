package run.rove.mobile.shell

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import androidx.core.content.FileProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File

/**
 * Handles downloads from the rove-web WebView (`blob:`, `data:`, and `http(s):`) by writing to a
 * private cache directory exposed via FileProvider and opening Android's share sheet, matching iOS #2466.
 */
object ShellDownloads {
    private val http = OkHttpClient()
    private const val MAX_AGE_MS = 60 * 60 * 1000L

    fun blobFetchScript(blobUrl: String, mimeType: String?, filename: String?): String = """
        (function() {
          fetch(${JsonPrimitive(blobUrl)}).then(function(r) { return r.blob(); }).then(function(blob) {
            var reader = new FileReader();
            reader.onloadend = function() {
              if (typeof reader.result === 'string' && window._roveShell) {
                window._roveShell.saveDownload(reader.result, blob.type || ${JsonPrimitive(mimeType.orEmpty())}, ${JsonPrimitive(filename.orEmpty())});
              }
            };
            reader.readAsDataURL(blob);
          }).catch(function() {});
        })();
    """.trimIndent()

    fun shareDataUrl(context: Context, dataUrl: String, fallbackMime: String, suggestedName: String) {
        val comma = dataUrl.indexOf(',')
        if (comma < 0) return
        val header = dataUrl.substring(0, comma)
        val body = dataUrl.substring(comma + 1)
        val mime = Regex("""^data:([^;,]+)""").find(header)?.groupValues?.get(1)
            ?.takeIf { it.isNotBlank() } ?: fallbackMime.ifBlank { "application/octet-stream" }
        val bytes = runCatching {
            if (";base64" in header.lowercase()) Base64.decode(body, Base64.DEFAULT)
            else body.toByteArray(Charsets.UTF_8)
        }.getOrNull() ?: return
        val name = sanitizeFilename(suggestedName.ifBlank { defaultName(mime) })
        shareBytes(context, bytes, mime, name)
    }

    fun downloadHttp(
        scope: CoroutineScope,
        context: Context,
        url: String,
        userAgent: String?,
        cookie: String?,
        contentDisposition: String?,
        mimeType: String?,
    ) {
        val appContext = context.applicationContext
        scope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val req = Request.Builder().url(url).apply {
                        if (!userAgent.isNullOrBlank()) header("User-Agent", userAgent)
                        if (!cookie.isNullOrBlank()) header("Cookie", cookie)
                    }.build()
                    http.newCall(req).execute().use { res ->
                        if (!res.isSuccessful) return@use null
                        val body = res.body ?: return@use null
                        val resolvedMime = res.header("Content-Type")?.substringBefore(';')?.trim()
                            ?.takeIf { it.isNotBlank() } ?: mimeType?.ifBlank { null } ?: "application/octet-stream"
                        val guessed = URLUtil.guessFileName(url, contentDisposition ?: res.header("Content-Disposition"), resolvedMime)
                        Triple(body.bytes(), resolvedMime, sanitizeFilename(guessed))
                    }
                }.getOrNull()
            } ?: return@launch
            shareBytes(appContext, result.first, result.second, result.third)
        }
    }

    private fun shareBytes(context: Context, bytes: ByteArray, mime: String, filename: String) {
        val dir = File(context.cacheDir, "downloads").apply { mkdirs() }
        pruneOld(dir)
        val file = File(dir, filename)
        runCatching { file.writeBytes(bytes) }.onFailure { return }
        val uri = runCatching {
            FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        }.getOrNull() ?: return
        val send = Intent(Intent.ACTION_SEND).apply {
            type = mime.ifBlank { "*/*" }
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, filename)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(send, filename).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(chooser) }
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

    private fun defaultName(mime: String): String {
        val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)?.takeIf { it.isNotBlank() }
        return if (ext != null) "rove-export.$ext" else "rove-export"
    }

    private fun sanitizeFilename(raw: String): String {
        val leaf = raw.substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("""[\u0000-\u001F\u007F<>:"|?*]"""), "_")
            .trim('.', ' ')
        return leaf.take(120).ifEmpty { "rove-export" }
    }
}
