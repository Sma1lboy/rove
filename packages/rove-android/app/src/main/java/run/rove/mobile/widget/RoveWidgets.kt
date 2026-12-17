package run.rove.mobile.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.updateAll
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import run.rove.mobile.MainActivity
import run.rove.mobile.data.wireJson
import run.rove.mobile.shell.ShellComputer

/**
 * Carries what the page reports to the Home screen. The page is the only source: a widget shows the last thing the open
 * app heard, with its time, and between two reports only its dates move on.
 */
object RoveWidgets {
    private const val ACTION_TICK = "run.rove.mobile.widget.TICK"
    private const val ACTION_PINNED = "run.rove.mobile.widget.PINNED"
    private const val EXTRA_WIDGET = "widget"
    private const val QUIET_MS = 1_000L

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var pendingSessions: Job? = null

    /** Bumped on every change: a Glance session that is still running redraws only for state it reads. */
    private val version = MutableStateFlow(0)

    /** What `read` finds now, read again after every change. */
    @Composable
    fun <T> current(read: () -> T): T {
        val seen by version.collectAsState()
        return remember(seen) { read() }
    }

    /** The page reports on every task change, so a burst is one write and one redraw. */
    fun reportSessions(context: Context, body: String, computer: ShellComputer) {
        val fresh = SessionsSnapshot.parse(body, KeptModWidget.key(computer), computer.display, System.currentTimeMillis()) ?: return
        pendingSessions?.cancel()
        pendingSessions = scope.launch {
            delay(QUIET_MS)
            WidgetStore(context).sessions = fresh
            redraw(context)
        }
    }

    /** Everything one computer gives this phone; returns its widgets' ids, or null when the message makes no sense. */
    fun reportMods(context: Context, body: String, computer: ShellComputer): Set<String>? {
        val fresh = runCatching { wireJson.decodeFromString<List<ModWidget>>(body) }.getOrNull() ?: return null
        replaceMods(context) { KeptModWidget.merged(fresh, KeptModWidget.key(computer), computer.display, it) }
        return fresh.mapTo(mutableSetOf()) { it.id }
    }

    /** A forgotten computer takes what it put on the Home screen with it. */
    fun forget(context: Context, computer: ShellComputer) {
        val key = KeptModWidget.key(computer)
        pendingSessions?.cancel()
        val store = WidgetStore(context)
        if (store.sessions?.computer == key) {
            store.sessions = null
            scope.launch { redraw(context) }
        }
        replaceMods(context) { kept -> kept.filter { it.computer != key } }
    }

    private fun replaceMods(context: Context, change: (List<KeptModWidget>) -> List<KeptModWidget>) {
        val store = WidgetStore(context)
        val kept = store.mods
        val next = change(kept)
        if (next == kept) return
        store.mods = next
        scope.launch { redraw(context) }
    }

    /** The launcher's own "Add to Home screen" sheet for one mod widget; nothing is added without the person's yes. */
    fun offerToPin(context: Context, id: String) {
        val manager = AppWidgetManager.getInstance(context)
        if (!manager.isRequestPinAppWidgetSupported) return
        val done = Intent(context, ModHomeReceiver::class.java).setAction(ACTION_PINNED).putExtra(EXTRA_WIDGET, id)
        // Mutable: the launcher answers with the new widget's id in it.
        val callback = PendingIntent.getBroadcast(context, 0, done, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
        val widget = WidgetStore(context).mods.firstOrNull { it.widget.id == id }?.widget ?: return
        scope.launch {
            val look = runCatching { Bundle().apply { putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, modWidgetPreview(context, widget)) } }.getOrNull()
            // The launcher may refuse while the app is leaving the screen; the person can still add it from there.
            runCatching { manager.requestPinAppWidget(ComponentName(context, ModHomeReceiver::class.java), look, callback) }
        }
    }

    fun pick(context: Context, appWidgetId: Int, id: String) {
        WidgetStore(context).pick(appWidgetId, id)
        scope.launch { redraw(context) }
    }

    /** A tap opens the app on one session or on a mod widget's switches (`PageOpen`). */
    fun openIntent(context: Context, extra: String, id: String): Intent = Intent(context, MainActivity::class.java)
        .setAction(Intent.ACTION_MAIN)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        .putExtra(extra, id)

    private suspend fun redraw(context: Context) {
        version.update { it + 1 }
        listOf<GlanceAppWidget>(SessionsWidget(), ModHomeWidget(), ModLockWidget()).forEach { it.updateAll(context) }
        scheduleTick(context)
    }

    /** One alarm for the next moment a date or an expiry changes what is drawn. It never wakes the phone for it. */
    private fun scheduleTick(context: Context) {
        val now = System.currentTimeMillis()
        val next = WidgetStore(context).mods.mapNotNull { it.widget.nextChange(now) }.minOrNull() ?: return
        val tick = PendingIntent.getBroadcast(
            context, 1, Intent(context, ModHomeReceiver::class.java).setAction(ACTION_TICK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        context.getSystemService(AlarmManager::class.java)?.set(AlarmManager.RTC, next, tick)
    }

    /** The receiver's own broadcasts; false for the system's. `receiver` keeps the process up until the redraw is done. */
    fun handle(receiver: BroadcastReceiver, context: Context, intent: Intent): Boolean {
        when (intent.action) {
            ACTION_PINNED -> {
                val appWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
                val id = intent.getStringExtra(EXTRA_WIDGET)
                if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID && id != null) WidgetStore(context).pick(appWidgetId, id)
            }
            ACTION_TICK -> {}
            else -> return false
        }
        val pending = receiver.goAsync()
        scope.launch { try { redraw(context) } finally { pending.finish() } }
        return true
    }

    /** After a restart or an app update the alarm is gone and the system asks every widget to draw again. */
    fun onSystemUpdate(context: Context) = scheduleTick(context)
}

class SessionsReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = SessionsWidget()
}

abstract class ModReceiver(override val glanceAppWidget: GlanceAppWidget) : GlanceAppWidgetReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!RoveWidgets.handle(this, context, intent)) super.onReceive(context, intent)
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        RoveWidgets.onSystemUpdate(context)
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        super.onDeleted(context, appWidgetIds)
        WidgetStore(context).unpick(appWidgetIds)
    }
}

class ModHomeReceiver : ModReceiver(ModHomeWidget())

class ModLockReceiver : ModReceiver(ModLockWidget())
