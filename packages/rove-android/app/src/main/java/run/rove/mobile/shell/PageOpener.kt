package run.rove.mobile.shell

import android.content.Intent
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.core.util.Consumer
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.serialization.json.JsonPrimitive
import run.rove.mobile.widget.WidgetStore

/** Holds what a tap on a widget or a notification named until the page that can open it has its sessions. */
class PageOpener {
    private var pending: PageOpen? = null
    private var page: WebView? = null

    fun loading() { page = null }

    fun ready(view: WebView) {
        page = view
        deliver()
    }

    fun ask(open: PageOpen, otherComputer: Boolean) {
        pending = open
        if (otherComputer) page = null
        deliver()
    }

    private fun deliver() {
        val view = page ?: return
        val open = pending ?: return
        pending = null
        view.evaluateJavascript("dispatchEvent(new CustomEvent(${JsonPrimitive(open.event)}, { detail: ${JsonPrimitive(open.id)} }))", null)
    }
}

/** Reads the widget tap the activity was started with, or gets while open, and brings that widget's computer on screen. */
@Composable
internal fun rememberPageOpen(model: ShellModel = viewModel()): PageOpener {
    val activity = LocalActivity.current as? ComponentActivity
    val opener = remember { PageOpener() }
    DisposableEffect(activity) {
        if (activity == null) return@DisposableEffect onDispose {}
        val store = WidgetStore(activity)
        val take = Consumer<Intent> { intent ->
            val task = intent.getStringExtra(PageOpen.EXTRA_TASK)?.ifBlank { null }
            val widget = intent.getStringExtra(PageOpen.EXTRA_WIDGET)?.ifBlank { null }
            val from = intent.getStringExtra(PageOpen.EXTRA_COMPUTER)?.ifBlank { null }
            // Once: turning the phone starts the activity again with the same intent.
            intent.removeExtra(PageOpen.EXTRA_TASK)
            intent.removeExtra(PageOpen.EXTRA_WIDGET)
            intent.removeExtra(PageOpen.EXTRA_COMPUTER)
            if (task != null) opener.ask(PageOpen("rove-open-task", task), model.show(from ?: store.sessions?.computer))
            if (widget != null) {
                opener.ask(PageOpen("rove-open-widget", widget), model.show(store.mods.firstOrNull { it.widget.id == widget }?.computer))
            }
        }
        take.accept(activity.intent)
        activity.addOnNewIntentListener(take)
        onDispose { activity.removeOnNewIntentListener(take) }
    }
    return opener
}
