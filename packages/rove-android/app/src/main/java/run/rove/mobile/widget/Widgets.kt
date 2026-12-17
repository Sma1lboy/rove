package run.rove.mobile.widget

import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.clickable
import androidx.glance.appwidget.ExperimentalGlanceRemoteViewsApi
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceRemoteViews
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.unit.ColorProvider
import run.rove.mobile.R
import run.rove.mobile.shell.PageOpen
import run.rove.mobile.widget.ModWidget.Shown
import run.rove.mobile.widget.ModWidget.Size

private val SMALL = DpSize(110.dp, 110.dp)
private val MEDIUM = DpSize(220.dp, 110.dp)
private val LARGE = DpSize(220.dp, 260.dp)

/** The rounded ground every widget stands on. A drawable, because Android 11 and older round nothing themselves. */
@Composable
private fun Ground(color: ColorProvider, tap: Intent, padding: Int = 16, content: @Composable () -> Unit) = Box(
    GlanceModifier.fillMaxSize().appWidgetBackground().cornerRadius(android.R.dimen.system_app_widget_background_radius)
        .background(ImageProvider(R.drawable.widget_ground), colorFilter = ColorFilter.tint(color))
        .clickable(actionStartActivity(tap)).padding(padding.dp),
) { content() }

// Sessions

/** How many sessions run, wait on you or failed, and which ones; a row opens its session. */
class SessionsWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(SMALL, MEDIUM))

    override suspend fun provideGlance(context: Context, id: GlanceId) = provideContent {
        GlanceTheme { SessionsContent(RoveWidgets.current { WidgetStore(context).sessions }) }
    }
}

@Composable
private fun SessionsContent(snapshot: SessionsSnapshot?) {
    val context = LocalContext.current
    val colors = GlanceTheme.colors
    val sessions = snapshot?.sessions.orEmpty()
    val counts = listOf(
        Triple(SessionsSnapshot.NEEDS, R.string.widget_needs, colors.primary),
        Triple(SessionsSnapshot.ERROR, R.string.widget_errors, colors.error),
        Triple(SessionsSnapshot.RUNNING, R.string.widget_running, WidgetPalette.SUCCESS),
    )
    val wide = LocalSize.current.width >= MEDIUM.width
    val first = sessions.firstOrNull()?.takeIf { !wide }?.id
    val open = RoveWidgets.openIntent(context, PageOpen.EXTRA_TASK, first.orEmpty())
    Ground(colors.widgetBackground, open) {
        Column(GlanceModifier.fillMaxSize()) {
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Icon(R.drawable.ic_shell_mark, 20.dp, colors.onSurface)
                WidgetText(context.getString(R.string.widget_sessions), 14, colors.onSurface, FontWeight.Medium, modifier = GlanceModifier.padding(start = 6.dp).defaultWeight())
                if (wide && snapshot != null) WidgetText(widgetClock(context, snapshot.at), 12, colors.onSurfaceVariant)
            }
            when {
                snapshot == null -> Message(R.string.widget_sessions_empty)
                !wide -> {
                    Spacer(GlanceModifier.defaultWeight())
                    counts.forEach { (state, label, color) -> CountLine(snapshot.count(state), context.getString(label), color) }
                    Spacer(GlanceModifier.defaultWeight())
                    WidgetText(sessions.firstOrNull()?.title ?: widgetClock(context, snapshot.at), 12, colors.onSurfaceVariant)
                }
                sessions.isEmpty() -> Message(R.string.widget_sessions_quiet)
                else -> LazyColumn(GlanceModifier.fillMaxWidth().defaultWeight().padding(top = 8.dp)) {
                    items(sessions.take(MAX_ROWS), itemId = { it.id.hashCode().toLong() }) { SessionRow(it) }
                }
            }
        }
    }
}

private const val MAX_ROWS = 20

@Composable
private fun Message(text: Int) = Box(GlanceModifier.fillMaxSize(), contentAlignment = Alignment.Center) {
    WidgetText(LocalContext.current.getString(text), 14, GlanceTheme.colors.onSurfaceVariant, lines = 3)
}

@Composable
private fun CountLine(count: Int, label: String, color: ColorProvider) {
    val colors = GlanceTheme.colors
    Row(verticalAlignment = Alignment.Bottom) {
        WidgetText(count.toString(), 20, if (count > 0) color else colors.onSurfaceVariant, FontWeight.Bold, modifier = GlanceModifier.width(24.dp))
        WidgetText(label, 13, colors.onSurfaceVariant, modifier = GlanceModifier.padding(bottom = 2.dp))
    }
}

@Composable
private fun SessionRow(session: WidgetSession) {
    val context = LocalContext.current
    val colors = GlanceTheme.colors
    val (icon, label, color) = when (session.state) {
        SessionsSnapshot.NEEDS -> Triple(R.drawable.ic_widget_needs, R.string.widget_needs, colors.primary)
        SessionsSnapshot.ERROR -> Triple(R.drawable.ic_widget_error, R.string.widget_errors, colors.error)
        else -> Triple(R.drawable.widget_dot, R.string.widget_running, WidgetPalette.SUCCESS)
    }
    Box(GlanceModifier.fillMaxWidth().padding(bottom = 4.dp)) {
        Row(
            GlanceModifier.fillMaxWidth().height(40.dp).cornerRadius(12.dp).background(colors.secondaryContainer)
                .clickable(actionStartActivity(RoveWidgets.openIntent(context, PageOpen.EXTRA_TASK, session.id))).padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(GlanceModifier.width(16.dp), contentAlignment = Alignment.Center) {
                Icon(icon, if (icon == R.drawable.widget_dot) 8.dp else 16.dp, color, context.getString(label))
            }
            WidgetText(session.title, 14, colors.onSecondaryContainer, FontWeight.Medium, modifier = GlanceModifier.padding(horizontal = 8.dp).defaultWeight())
            session.project?.let { WidgetText(it, 12, colors.onSurfaceVariant) }
        }
    }
}

// From a mod

/** The widgets that mods draw. Android fixes an app's widget kinds at build time, so each one on screen picks its mod widget. */
abstract class ModGlanceWidget(private val lock: Boolean) : GlanceAppWidget() {
    override val sizeMode = if (lock) SizeMode.Single else SizeMode.Responsive(setOf(SMALL, MEDIUM, LARGE))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(id)
        provideContent {
            val store = WidgetStore(context)
            val picked = RoveWidgets.current { store.picked(appWidgetId) }
            val all = RoveWidgets.current { store.mods }
            GlanceTheme { ModContent(appWidgetId, picked, all) }
        }
    }

    @Composable
    private fun ModContent(appWidgetId: Int, picked: String?, all: List<KeptModWidget>) {
        val context = LocalContext.current
        val kept = all.firstOrNull { it.widget.id == picked }
        val at = LocalSize.current
        val size = when {
            lock -> Size.LOCK
            at.width < MEDIUM.width -> Size.SMALL
            at.height < LARGE.height -> Size.MEDIUM
            else -> Size.LARGE
        }
        val now = System.currentTimeMillis()
        val shown = kept?.widget?.shown(size, now) ?: when {
            picked != null -> Shown.Note.GONE
            all.isEmpty() -> Shown.Note.NONE_YET
            else -> Shown.Note.CHOOSE
        }
        val tap = if (shown == Shown.Note.CHOOSE) ModWidgetPicker.intent(context, appWidgetId)
            else RoveWidgets.openIntent(context, PageOpen.EXTRA_WIDGET, kept?.widget?.id ?: "none")
        ModCard(kept?.widget, shown, now, tap, lock)
    }
}

@Composable
private fun ModCard(widget: ModWidget?, shown: Shown, now: Long, tap: Intent, lock: Boolean) {
    val palette = WidgetPalette.of(shown)
    Ground(palette.ground, tap, if (lock) 12 else 16) { ModWidgetCard(widget?.title.orEmpty(), shown, widget?.at?.toLong(), now, palette, lock) }
}

/** One mod widget as it will look, for the launcher's "Add to Home screen" sheet. */
@OptIn(ExperimentalGlanceRemoteViewsApi::class)
suspend fun modWidgetPreview(context: Context, widget: ModWidget): RemoteViews {
    val now = System.currentTimeMillis()
    val tap = RoveWidgets.openIntent(context, PageOpen.EXTRA_WIDGET, widget.id)
    return GlanceRemoteViews().compose(context, DpSize(330.dp, 150.dp)) {
        GlanceTheme { ModCard(widget, widget.shown(Size.MEDIUM, now), now, tap, lock = false) }
    }.remoteViews
}

class ModHomeWidget : ModGlanceWidget(lock = false)

/** Only what the person allowed on the Lock screen, drawn with the mod's `lock` layout. */
class ModLockWidget : ModGlanceWidget(lock = true)
