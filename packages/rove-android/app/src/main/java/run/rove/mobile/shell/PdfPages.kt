package run.rove.mobile.shell

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import run.rove.mobile.R
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID

class PdfPages(private val context: Context) {
    @Serializable
    data class PageAsk(val id: String, val page: Int, val width: Int)

    private val turn = Mutex()
    private val open = LinkedHashMap<String, PdfRenderer>()
    private val folder = File(context.cacheDir, "pdf/${UUID.randomUUID()}")

    suspend fun open(data: String): JsonElement = turn.withLock {
        withContext(Dispatchers.IO) {
            val id = UUID.randomUUID().toString()
            try {
                if (folder.mkdirs()) sweep()
                File(folder, id).writeBytes(Base64.decode(data, Base64.DEFAULT))
                val pdf = renderer(id)
                buildJsonObject {
                    put("id", id)
                    putJsonArray("pages") {
                        for (at in 0 until pdf.pageCount) pdf.openPage(at).use { page -> addJsonArray { add(page.width); add(page.height) } }
                    }
                }
            } catch (why: Exception) {
                File(folder, id).delete()
                buildJsonObject { put("error", context.getString(if (why is SecurityException) R.string.shell_pdf_locked else R.string.shell_pdf_broken)) }
            }
        }
    }

    suspend fun page(ask: PageAsk): JsonElement? = turn.withLock {
        withContext(Dispatchers.IO) {
            runCatching {
                renderer(ask.id).openPage(ask.page).use { page ->
                    val width = ask.width.coerceIn(1, WIDEST)
                    val height = (width.toLong() * page.height / page.width).toInt().coerceIn(1, TALLEST)
                    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                    bitmap.eraseColor(Color.WHITE)
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    val out = ByteArrayOutputStream()
                    bitmap.compress(Bitmap.CompressFormat.JPEG, QUALITY, out)
                    bitmap.recycle()
                    JsonPrimitive(Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
                }
            }.getOrNull()
        }
    }

    suspend fun close() = turn.withLock {
        withContext(Dispatchers.IO) {
            open.values.forEach { it.close() }
            open.clear()
            folder.deleteRecursively()
        }
    }

    private fun sweep() {
        val old = System.currentTimeMillis() - DAY_MS
        folder.parentFile?.listFiles()?.forEach { if (it.lastModified() < old) it.deleteRecursively() }
    }

    private fun renderer(id: String): PdfRenderer = open.getOrPut(id) {
        while (open.size >= MOST_OPEN) open.remove(open.keys.first())?.close()
        PdfRenderer(ParcelFileDescriptor.open(File(folder, id), ParcelFileDescriptor.MODE_READ_ONLY))
    }

    private companion object {
        const val MOST_OPEN = 3
        const val WIDEST = 2_600
        const val TALLEST = 8_000
        const val QUALITY = 92
        const val DAY_MS = 24 * 60 * 60 * 1000L
    }
}
