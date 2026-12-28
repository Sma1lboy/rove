package run.rove.mobile.shell

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.view.HapticFeedbackConstants
import android.webkit.WebView
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import run.rove.mobile.R
import run.rove.mobile.data.wireJson

@Serializable
data class Held(val link: String? = null, val name: String = "", val picture: Boolean = false)

internal fun linkWords(link: String): Pair<String, String?> {
    val bare = link.substringAfter("://", "").ifEmpty { return link.substringAfter(':') to null }
    val host = bare.substringBefore('/').substringBefore('?').substringBefore('#')
    return host.removePrefix("www.") to bare.removePrefix(host).takeIf { it.length > 1 }
}

class PageExtras(private val context: Context, private val scope: CoroutineScope, private val web: () -> WebView?) {
    val files = PageFiles(context)
    val notices = SnackbarHostState()
    val canSave = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
    var held by mutableStateOf<Held?>(null)
    private var read = CompletableDeferred<PageBytes?>()

    fun hold(body: String) {
        val now = runCatching { wireJson.decodeFromString<Held>(body) }.getOrNull() ?: return
        read = CompletableDeferred()
        held = now
        web()?.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
    }

    fun pictureRead(body: String) {
        val into = read
        val name = held?.name.orEmpty()
        scope.launch {
            into.complete(wireJson.decodeFromString<PageFile>(body).let { files.read(it.copy(name = name), context.getString(R.string.shell_picture)) })
        }
    }

    suspend fun picture(): PageBytes? = read.await()

    private fun withPicture(act: suspend (PageBytes) -> Unit) = scope.launch {
        picture()?.let { act(it) } ?: notices.showSnackbar(context.getString(R.string.shell_picture_unread))
    }

    fun sharePicture() = withPicture { files.share(it) }
    fun savePicture() = withPicture { saved(it, picture = true) }
    fun copyPicture() = withPicture { if (files.copy(it)) copied() }

    fun openLink() { web()?.evaluateJavascript("window.__roveHeld?.open()", null) }

    fun copyLink(link: String) {
        context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Rove", link.removePrefix("mailto:").removePrefix("tel:")))
        scope.launch { copied() }
    }

    fun shareLink(link: String) {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, link)
        runCatching { context.startActivity(Intent.createChooser(send, null)) }
    }

    fun save(body: String) = withFile(body) { saved(it, picture = false) }
    fun open(body: String) = withFile(body) { files.open(it) }

    private fun withFile(body: String, act: suspend (PageBytes) -> Unit) {
        val file = runCatching { wireJson.decodeFromString<PageFile>(body) }.getOrNull() ?: return
        scope.launch { files.read(file, "rove-export")?.let { act(it) } }
    }

    suspend fun saved(file: PageBytes, picture: Boolean) {
        val uri: Uri = files.save(file, picture) ?: return files.share(file)
        val said = context.getString(if (picture) R.string.shell_picture_saved else R.string.shell_file_saved, file.name)
        val pressed = notices.showSnackbar(said, context.getString(R.string.shell_open), duration = SnackbarDuration.Long)
        if (pressed == SnackbarResult.ActionPerformed && !files.view(uri, file.type)) files.share(file)
    }

    private suspend fun copied() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) notices.showSnackbar(context.getString(R.string.shell_copied))
    }
}
