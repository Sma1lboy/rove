package run.rove.mobile.shell

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.MimeTypeMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import okhttp3.OkHttpClient
import okhttp3.Request

@Serializable
data class PageFile(val name: String = "", val type: String = "", val data: String? = null, val url: String? = null) {
    fun fileName(fallback: String): String {
        val leaf = ShellDownloads.sanitizeFilename(name.ifBlank { fallback })
        val known = MimeTypeMap.getSingleton()
        if (known.getMimeTypeFromExtension(leaf.substringAfterLast('.', "").lowercase()) != null) return leaf
        return known.getExtensionFromMimeType(type)?.let { "$leaf.$it" } ?: leaf
    }
}

class PageBytes(val bytes: ByteArray, val type: String, val name: String)

class PageFiles(private val context: Context) {
    suspend fun read(file: PageFile, fallback: String): PageBytes? = withContext(Dispatchers.IO) {
        runCatching {
            val url = file.url
            when {
                file.data != null -> PageBytes(Base64.decode(file.data, Base64.DEFAULT), file.type.ifBlank { "application/octet-stream" }, file.fileName(fallback))
                url == null -> null
                url.startsWith("data:") -> {
                    val type = url.substringAfter("data:").substringBefore(',').substringBefore(';')
                    val body = url.substringAfter(',')
                    val bytes = if (";base64" in url.substringBefore(',')) Base64.decode(body, Base64.DEFAULT) else Uri.decode(body).toByteArray()
                    PageBytes(bytes, type, file.copy(type = type).fileName(fallback))
                }
                url.startsWith("https://") || url.startsWith("http://") -> http.newCall(Request.Builder().url(url).build()).execute().use { answer ->
                    val type = answer.header("Content-Type")?.substringBefore(';')?.trim().orEmpty()
                    if (!answer.isSuccessful || !type.startsWith("image/")) null
                    else answer.body?.bytes()?.let { PageBytes(it, type, file.copy(type = type).fileName(fallback)) }
                }
                else -> null
            }
        }.getOrNull()?.takeIf { it.bytes.isNotEmpty() }
    }

    suspend fun save(file: PageBytes, picture: Boolean): Uri? = withContext(Dispatchers.IO) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@withContext null
        val all = if (picture) MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) else MediaStore.Downloads.EXTERNAL_CONTENT_URI
        val folder = if (picture) "${Environment.DIRECTORY_PICTURES}/Rove" else Environment.DIRECTORY_DOWNLOADS
        val resolver = context.contentResolver
        val row = runCatching {
            resolver.insert(all, ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
                put(MediaStore.MediaColumns.MIME_TYPE, file.type)
                put(MediaStore.MediaColumns.RELATIVE_PATH, folder)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            })
        }.getOrNull() ?: return@withContext null
        runCatching {
            checkNotNull(resolver.openOutputStream(row)).use { it.write(file.bytes) }
            resolver.update(row, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            row
        }.onFailure { resolver.delete(row, null, null) }.getOrNull()
    }

    suspend fun share(file: PageBytes) {
        val uri = shared(file) ?: return
        ShellDownloads.share(context, uri, file.type, file.name)
    }

    suspend fun copy(file: PageBytes): Boolean {
        val uri = shared(file) ?: return false
        return runCatching {
            checkNotNull(context.getSystemService(ClipboardManager::class.java)).setPrimaryClip(ClipData.newUri(context.contentResolver, file.name, uri))
        }.isSuccess
    }

    suspend fun open(file: PageBytes) {
        val uri = shared(file) ?: return
        if (!view(uri, file.type)) ShellDownloads.share(context, uri, file.type, file.name)
    }

    fun view(uri: Uri, type: String): Boolean = try {
        context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        true
    } catch (_: ActivityNotFoundException) {
        false
    }

    private suspend fun shared(file: PageBytes): Uri? = withContext(Dispatchers.IO) { ShellDownloads.keep(context, file.bytes, file.name) }

    private companion object {
        val http = OkHttpClient()
    }
}
