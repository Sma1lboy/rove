package run.rove.mobile.widget

import android.content.Context
import androidx.core.content.edit
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import run.rove.mobile.data.wireJson

/** One session the page wants a look at (`sessions:` on the shell channel, rove-web `ios-widget.ts`). */
@Serializable
data class WidgetSession(val id: String, val title: String, val state: String, val project: String? = null)

/** Everything the sessions widget draws. `computer` is `KeptModWidget.key`. */
@Serializable
data class SessionsSnapshot(val computer: String, val source: String, val sessions: List<WidgetSession>, val at: Long) {
    fun count(state: String) = sessions.count { it.state == state }

    companion object {
        const val NEEDS = "needs"
        const val ERROR = "error"
        const val RUNNING = "running"
        private val ORDER = listOf(NEEDS, ERROR, RUNNING)

        /** The page's report, waiting ones first, page order within a state; null when it is not a list of sessions. */
        fun parse(body: String, computer: String, source: String, at: Long): SessionsSnapshot? {
            val all = runCatching { wireJson.decodeFromString<List<WidgetSession>>(body) }.getOrNull() ?: return null
            return SessionsSnapshot(computer, source, ORDER.flatMap { state -> all.filter { it.state == state } }, at)
        }
    }
}

/** What the widgets read: the app writes it, the launcher shows it, nothing is fetched on its own. */
class WidgetStore(context: Context) {
    private val prefs = context.getSharedPreferences("widgets", Context.MODE_PRIVATE)

    var sessions: SessionsSnapshot?
        get() = read("sessions")
        set(value) = prefs.edit { if (value == null) remove("sessions") else putString("sessions", wireJson.encodeToString(value)) }

    var mods: List<KeptModWidget>
        get() = read<List<KeptModWidget>>("mods").orEmpty()
        set(value) = prefs.edit { putString("mods", wireJson.encodeToString(value)) }

    /** The mod widget the person picked for one widget on the Home screen. */
    fun picked(appWidgetId: Int): String? = prefs.getString("pick-$appWidgetId", null)
    fun pick(appWidgetId: Int, id: String) = prefs.edit { putString("pick-$appWidgetId", id) }
    fun unpick(appWidgetIds: IntArray) = prefs.edit { appWidgetIds.forEach { remove("pick-$it") } }

    private inline fun <reified T> read(key: String): T? =
        prefs.getString(key, null)?.let { runCatching { wireJson.decodeFromString<T>(it) }.getOrNull() }
}
