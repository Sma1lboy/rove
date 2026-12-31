package run.rove.mobile.shell

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import run.rove.mobile.R
import run.rove.mobile.data.NotificationPrefs
import run.rove.mobile.data.wireJson
import run.rove.mobile.widget.SessionsSnapshot
import run.rove.mobile.widget.RoveWidgets
import kotlin.concurrent.thread

/** What a widget's tap opens, by the event the page listens for (rove-web `ios-widget.ts`, `widget-feed.ts`). */
data class PageOpen(val event: String, val id: String) {
    companion object {
        const val EXTRA_TASK = "open_task"
        const val EXTRA_WIDGET = "open_widget"
        /** The computer a notification came from, as `KeptModWidget.key`. */
        const val EXTRA_COMPUTER = "open_computer"
    }
}

/** Answers `assets/shell/page.js`: what rove-web asks of a browser that a WebView leaves out, and what the widgets show. */
class PageHost(
    private val web: WebView,
    private val scope: CoroutineScope,
    private val computer: () -> ShellComputer,
    /** Asks for the microphone if need be, then says whether the app may use it. */
    private val allowMic: ((Boolean) -> Unit) -> Unit,
    /** Shows Android's question about notifications, then calls back. */
    private val askNotices: (() -> Unit) -> Unit,
    /** The `shell`, `haptic` and `theme` words of rove-web's app channels. */
    private val onShell: (String, String) -> Unit,
    private val onBack: (Boolean) -> Unit,
    private val onEdges: (Pair<Int, Int>?) -> Unit,
    /** The page has its sessions, so it can open one by name. */
    private val onReady: () -> Unit,
    private val extras: PageExtras,
) {
    @Serializable
    private data class Ask(val ask: String, val id: Int = 0, val body: String = "")

    private val context: Context = web.context
    private val mic = PageMic()
    private val pdf = PdfPages(context)
    private val notices = PageNotices(context)
    private var asking = false
    private var widgets: Set<String>? = null

    fun attach() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(web, "_roveHost", setOf("*")) { _, message, origin, isMainFrame, reply ->
            // Only the page itself: the browser panel's frames are other people's sites.
            if (!isMainFrame || message.type != WebMessageCompat.TYPE_STRING || !ShellLink.sameOrigin(origin.toString(), computer().origin)) {
                return@addWebMessageListener
            }
            runCatching { wireJson.decodeFromString<Ask>(message.data.orEmpty()) }.getOrNull()?.let { answer(it, reply) }
        }
    }

    fun stop() {
        mic.stop()
        extras.held = null
        CoroutineScope(Dispatchers.IO).launch { pdf.close() }
    }

    private fun answer(ask: Ask, reply: JavaScriptReplyProxy) {
        fun send(result: JsonElement) = reply.postMessage(buildJsonObject { put("id", ask.id); put("result", result) }.toString())
        when (ask.ask) {
            "copy" -> runCatching {
                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Rove", ask.body))
            }
            "paste" -> scope.launch { send(withContext(Dispatchers.IO) { pasted(context) } ?: JsonNull) }
            "mic" -> allowMic { allowed ->
                val error = if (allowed) {
                    mic.start { pcm -> reply.postMessage(buildJsonObject { put("pcm", Base64.encodeToString(pcm, Base64.NO_WRAP)) }.toString()) }
                } else R.string.shell_mic_denied
                send(buildJsonObject {
                    if (error != null) put("error", context.getString(error)) else put("rate", PageMic.RATE)
                })
            }
            "micOff" -> mic.stop()
            "shell", "haptic", "theme" -> onShell(ask.ask, ask.body)
            "notices" -> send(JsonPrimitive(notices.state()))
            "noticesAsk" -> askOnce { send(JsonPrimitive(notices.state())) }
            "notice" -> notices.post(ask.body, computer())
            "noticeClose" -> notices.close(ask.body)
            "back" -> onBack(ask.body == "true")
            "edges" -> {
                val colors = ask.body.split('|').mapNotNull(::parseCssColor)
                onEdges(if (colors.size == 2) colors[0] to colors[1] else null)
            }
            "held" -> extras.hold(ask.body)
            "heldPicture" -> extras.pictureRead(ask.body)
            "save" -> extras.save(ask.body)
            "open" -> extras.open(ask.body)
            "pdf" -> scope.launch { send(pdf.open(ask.body)) }
            "pdfPage" -> scope.launch {
                send(runCatching { wireJson.decodeFromString<PdfPages.PageAsk>(ask.body) }.getOrNull()?.let { pdf.page(it) } ?: JsonNull)
            }
            "sessions" -> {
                RoveWidgets.reportSessions(context, ask.body, computer())
                onReady()
                // The moment the answer matters: an agent is at work and the person may put the phone down.
                if (notices.unasked && (SessionsSnapshot.parse(ask.body, "", "", 0)?.count(SessionsSnapshot.RUNNING) ?: 0) > 0) askOnce {}
            }
            "widgets" -> {
                val now = RoveWidgets.reportMods(context, ask.body, computer()) ?: return
                // One that was not there a moment ago was just switched on in Settings: offer to put it on the Home screen.
                widgets?.let { before -> (now - before).singleOrNull() }?.let { RoveWidgets.offerToPin(context, it) }
                widgets = now
            }
        }
    }

    /** While Android still shows its question; after that the answer is in the system's settings. */
    private fun askOnce(then: () -> Unit) {
        if (asking || notices.state() != "default") return then()
        asking = true
        askNotices {
            asking = false
            NotificationPrefs.markAsked(context)
            web.evaluateJavascript("window.__roveNotices?.()", null)
            then()
        }
    }

    fun clearNotices() = notices.clear()

    private companion object {
        /** The picture or PDF on the clipboard, as the page's `ClipboardItem` wants it; null when there is none. */
        fun pasted(context: Context): JsonElement? = runCatching {
            val clip = context.getSystemService(ClipboardManager::class.java)?.primaryClip ?: return null
            (0 until clip.itemCount).firstNotNullOfOrNull { i -> clip.getItemAt(i).uri?.let { file(context, it) } }
        }.getOrNull()

        fun file(context: Context, uri: Uri): JsonElement? {
            val type = context.contentResolver.getType(uri)?.takeIf { it.startsWith("image/") || it == "application/pdf" } ?: return null
            val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
            return buildJsonObject {
                put("type", JsonPrimitive(type))
                put("data", JsonPrimitive(Base64.encodeToString(bytes, Base64.NO_WRAP)))
            }
        }
    }
}

/** The microphone as 16-bit mono in short blocks, while a page that has none of its own records. */
class PageMic {
    private val main = Handler(Looper.getMainLooper())
    private var record: AudioRecord? = null

    /** What went wrong as a string resource, or null once it records. `push` runs on the main thread. */
    @SuppressLint("MissingPermission")
    fun start(push: (ByteArray) -> Unit): Int? {
        stop()
        val smallest = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val next = runCatching {
            AudioRecord(MediaRecorder.AudioSource.MIC, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(smallest, BLOCK * 8))
        }.getOrNull()
        if (next?.state != AudioRecord.STATE_INITIALIZED || runCatching { next.startRecording() }.isFailure) {
            next?.release()
            return R.string.shell_mic_missing
        }
        record = next
        thread(name = "page-mic") {
            val block = ByteArray(BLOCK)
            while (true) {
                val read = next.read(block, 0, block.size)
                if (read <= 0) break
                val pcm = block.copyOf(read)
                main.post { if (record === next) push(pcm) }
            }
            next.release()
        }
        return null
    }

    fun stop() {
        val old = record ?: return
        record = null
        // The reading thread sees the end and lets go of the device.
        runCatching { old.stop() }
    }

    companion object {
        /** The one rate every Android device records at. */
        const val RATE = 44_100
        private const val BLOCK = 2 * 1764
    }
}
