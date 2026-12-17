package run.rove.mobile.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.text.format.DateFormat
import android.text.format.DateUtils
import androidx.annotation.DrawableRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.createBitmap
import androidx.glance.ColorFilter
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.cornerRadius
import androidx.glance.background
import androidx.glance.color.ColorProvider
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.RowScope
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import run.rove.mobile.R
import run.rove.mobile.shell.parseCssColor
import run.rove.mobile.widget.ModWidget.Node
import run.rove.mobile.widget.ModWidget.Shown
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlin.math.min
import kotlin.math.roundToInt

/** The colours one widget draws with: the phone's own (Material You where it has it), or the author's three. */
class WidgetPalette(
    val ground: ColorProvider,
    val ink: ColorProvider,
    val accent: ColorProvider,
    val muted: ColorProvider,
    val line: ColorProvider,
    val soft: ColorProvider,
    private val error: ColorProvider,
    private val own: ModWidget.Colors? = null,
) {
    /** Inside a `solid` panel: text and background trade places. */
    val swapped: WidgetPalette? get() = own?.let { of(ModWidget.Colors(background = it.text, text = it.background, accent = it.background), error) }

    fun tone(name: String?): ColorProvider = when {
        name == "accent" -> accent
        name == "muted" -> muted
        own != null -> ink
        name == "error" -> error
        name == "success" -> SUCCESS
        name == "warning" -> WARNING
        else -> ink
    }

    companion object {
        // Material You has no role for these two; rove-web's own, each dark enough or light enough on its theme.
        val SUCCESS = ColorProvider(day = Color(0xFF2E7C4C), night = Color(0xFF9ACA86))
        val WARNING = ColorProvider(day = Color(0xFF8A6220), night = Color(0xFFE8C96B))

        private fun of(colors: ModWidget.Colors, error: ColorProvider): WidgetPalette? {
            val (ground, ink, accent) = listOf(colors.background, colors.text, colors.accent).map { Color(parseCssColor(it) ?: return null) }
            return WidgetPalette(
                ColorProvider(ground), ColorProvider(ink), ColorProvider(accent), ColorProvider(ink.copy(alpha = 0.75f)),
                ColorProvider(ink.copy(alpha = 0.22f)), ColorProvider(ink.copy(alpha = 0.12f)), error, colors,
            )
        }

        @Composable
        fun of(shown: Shown?): WidgetPalette {
            val c = GlanceTheme.colors
            return (shown as? Shown.Drawn)?.colors?.let { of(it, c.error) }
                ?: WidgetPalette(c.widgetBackground, c.onSurface, c.primary, c.onSurfaceVariant, c.outline, c.secondaryContainer, c.error)
        }
    }
}

/** A widget's text size: it follows the phone's font size a little, because the frame and the author's layout are fixed. */
private fun points(context: Context, size: Int): TextUnit {
    val scale = context.resources.configuration.fontScale
    return (size * min(scale, 1.15f) / scale).sp
}

@Composable
fun WidgetText(
    text: String,
    size: Int,
    color: ColorProvider,
    weight: FontWeight = FontWeight.Normal,
    lines: Int = 1,
    modifier: GlanceModifier = GlanceModifier,
) = Text(text, modifier, TextStyle(color = color, fontSize = points(LocalContext.current, size), fontWeight = weight), maxLines = lines)

/** The time of day, with the date in front when it was another day. */
fun widgetClock(context: Context, at: Long): String {
    val time = DateFormat.getTimeFormat(context).format(at)
    return if (DateUtils.isToday(at)) time else "${DateUtils.formatDateTime(context, at, DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_MONTH)} $time"
}

/** The author's layout, and under it when Rove last synced it. rove-web previews the same layouts in `widget-face.tsx`. */
@Composable
fun ModWidgetCard(title: String, shown: Shown, at: Long?, now: Long, palette: WidgetPalette, lock: Boolean = false) {
    val context = LocalContext.current
    Column(GlanceModifier.fillMaxSize()) {
        if (shown is Shown.Drawn) {
            val node = shown.node
            val tall = node.direction != "row" && node.children.any { it.type == "spacer" }
            val align = if (lock) Alignment.Top else Alignment.CenterVertically
            Column(GlanceModifier.fillMaxWidth().defaultWeight(), verticalAlignment = align) {
                Piece(node, Face(shown.values, palette, now), if (tall) Room.ALL else Room.WIDTH)
            }
        } else {
            if (title.isNotEmpty()) WidgetText(title, 13, palette.muted)
            Spacer(GlanceModifier.defaultWeight())
            val (head, what) = words(shown as Shown.Note)
            WidgetText(context.getString(head), 15, palette.ink, FontWeight.Medium, lines = 2)
            WidgetText(context.getString(what), 13, palette.muted, lines = 3)
            Spacer(GlanceModifier.defaultWeight())
        }
        if (at != null && (shown is Shown.Drawn || shown == Shown.Note.STALE)) {
            val synced = if (shown is Shown.Drawn) R.string.widget_synced else R.string.widget_last_synced
            WidgetText(context.getString(synced, widgetClock(context, at)), 11, palette.muted, modifier = GlanceModifier.padding(top = 4.dp))
        }
    }
}

private fun words(note: Shown.Note): Pair<Int, Int> = when (note) {
    Shown.Note.STALE -> R.string.widget_stale to R.string.widget_stale_hint
    Shown.Note.WAITING -> R.string.widget_waiting to R.string.widget_waiting_hint
    Shown.Note.PAUSED -> R.string.widget_paused to R.string.widget_paused_hint
    Shown.Note.LOCK_OFF -> R.string.widget_lock_off to R.string.widget_lock_off_hint
    Shown.Note.MEDIUM_ONLY -> R.string.widget_wide_only to R.string.widget_wide_only_hint
    Shown.Note.UPDATE_ROVE -> R.string.widget_update to R.string.widget_update_hint
    Shown.Note.GONE -> R.string.widget_gone to R.string.widget_gone_hint
    Shown.Note.CHOOSE -> R.string.widget_choose to R.string.widget_choose_hint
    Shown.Note.NONE_YET -> R.string.widget_none to R.string.widget_none_hint
}

private class Face(val values: Map<String, JsonElement>, val palette: WidgetPalette, val now: Long) {
    fun with(other: WidgetPalette) = Face(values, other, now)
    fun number(field: String?): Double = ModWidget.number(values[field ?: ""])
}

private val POINTS = mapOf("small" to 12, "body" to 14, "title" to 18, "large" to 36)
private val GAPS = listOf(0.dp, 4.dp, 8.dp, 16.dp)

private fun format(n: Double): String = NumberFormat.getInstance().apply { maximumFractionDigits = 2 }.format(n)

/** Takes all the width it is given, so beside other pieces it gets what they leave. */
private fun Node.stretches(): Boolean = when (type) {
    "list" -> true
    "progress" -> (shape ?: "bar") == "bar"
    "stack" -> fill != null || children.any { it.type == "spacer" || it.stretches() }
    else -> false
}

/** How much of its place a stack takes: all of it, its width, or only what it holds (a stack in a row). */
private enum class Room { ALL, WIDTH, OWN }

@Composable
private fun Piece(node: Node, face: Face, room: Room = Room.WIDTH) {
    when (node.type) {
        "stack" -> Stack(node, face, room)
        "divider" -> Box(GlanceModifier.fillMaxWidth().height(1.dp).background(face.palette.line)) {}
        "text" -> (node.text ?: ModWidget.text(face.values[node.value ?: ""]))?.let {
            WidgetText(it, node.points(), face.palette.tone(node.tone), if (node.bold) FontWeight.Bold else FontWeight.Normal, node.lines ?: 1)
        }
        "metric" -> Measured(node, format(face.number(node.value)), face)
        "symbol" -> Icon(symbol(node.name), maxOf(16, node.points() + 4).dp, face.palette.tone(node.tone))
        "date" -> DatePiece(node, face)
        "list" -> ListPiece(node, face)
        "progress" -> when (node.shape) {
            "ring" -> Ring(node, face)
            "dots" -> Dots(node, face)
            else -> LinearProgressIndicator(
                face.share(node), GlanceModifier.fillMaxWidth().height(6.dp).cornerRadius(3.dp), face.palette.tone(node.tone ?: "accent"), face.palette.soft,
            )
        }
    }
}

private fun Node.points() = POINTS[size ?: "body"] ?: 14

@Composable
private fun Stack(node: Node, own: Face, room: Room) {
    val solid = if (node.fill == "solid") own.palette.swapped else null
    val face = solid?.let(own::with) ?: own
    val gap = GAPS[(node.gap ?: 1).coerceIn(0, 3)]
    var modifier: GlanceModifier = when (room) {
        Room.ALL -> GlanceModifier.fillMaxSize()
        Room.WIDTH -> GlanceModifier.fillMaxWidth()
        Room.OWN -> GlanceModifier
    }
    if (node.fill != null) modifier = modifier.background(solid?.ground ?: face.palette.soft).cornerRadius(10.dp).padding(10.dp)
    if (node.direction == "row") {
        val align = when (node.align) { "start" -> Alignment.Top; "end" -> Alignment.Bottom; else -> Alignment.CenterVertically }
        val panels = node.children.any { it.type == "stack" && it.fill != null }
        Row(modifier, verticalAlignment = align) { node.children.forEachIndexed { i, child -> Beside(child, face, if (i == 0) 0.dp else gap, panels) } }
    } else {
        val align = when (node.align) { "center" -> Alignment.CenterHorizontally; "end" -> Alignment.End; else -> Alignment.Start }
        Column(modifier, horizontalAlignment = align) {
            // ponytail: RemoteViews holds ten children; a longer column nests, and a spacer past the tenth does nothing.
            if (node.children.size > MAX_CHILDREN) {
                node.children.chunked(MAX_CHILDREN).forEachIndexed { part, some ->
                    Column(horizontalAlignment = align) { some.forEachIndexed { i, child -> Gap(top = if (part + i == 0) 0.dp else gap) { Piece(child, face) } } }
                }
            } else {
                node.children.forEachIndexed { i, child ->
                    if (child.type == "spacer") Spacer(GlanceModifier.defaultWeight()) else Gap(top = if (i == 0) 0.dp else gap) { Piece(child, face) }
                }
            }
        }
    }
}

private const val MAX_CHILDREN = 10

/** One piece of a row. `panels`: a row that has a panel gives every stack in it the same width. */
@Composable
private fun RowScope.Beside(node: Node, face: Face, gap: Dp, panels: Boolean) {
    when {
        node.type == "spacer" -> Spacer(GlanceModifier.defaultWeight())
        node.type == "divider" -> Gap(start = gap) { Box(GlanceModifier.width(1.dp).fillMaxHeight().background(face.palette.line)) {} }
        node.stretches() || (panels && node.type == "stack") -> {
            // Beside it, not inside: the weight shares out what is left, and the first one has no gap.
            if (gap.value > 0f) Spacer(GlanceModifier.width(gap))
            Box(GlanceModifier.defaultWeight()) { Piece(node, face) }
        }
        else -> Gap(start = gap) { Piece(node, face, Room.OWN) }
    }
}

/** Glance has no margins: a gap is the padding of a box around the piece. */
@Composable
private fun Gap(start: Dp = 0.dp, top: Dp = 0.dp, content: @Composable () -> Unit) {
    if (start.value == 0f && top.value == 0f) content() else Box(GlanceModifier.padding(start = start, top = top)) { content() }
}

@DrawableRes
private fun symbol(name: String?): Int = when (name) {
    "star" -> R.drawable.ic_widget_star
    "heart" -> R.drawable.ic_widget_heart
    "bell" -> R.drawable.ic_widget_bell
    "calendar" -> R.drawable.ic_widget_calendar
    "clock" -> R.drawable.ic_widget_clock
    "drop" -> R.drawable.ic_widget_drop
    "leaf" -> R.drawable.ic_widget_leaf
    "flame" -> R.drawable.ic_widget_flame
    "run" -> R.drawable.ic_widget_run
    "book" -> R.drawable.ic_widget_book
    "cart" -> R.drawable.ic_widget_cart
    "gift" -> R.drawable.ic_widget_gift
    "mail" -> R.drawable.ic_widget_mail
    "chat" -> R.drawable.ic_widget_chat
    "pin" -> R.drawable.ic_widget_pin
    "trophy" -> R.drawable.ic_widget_trophy
    else -> R.drawable.ic_widget_check
}

@Composable
fun Icon(@DrawableRes icon: Int, size: Dp, color: ColorProvider, label: String? = null) =
    Image(ImageProvider(icon), label, GlanceModifier.size(size), colorFilter = ColorFilter.tint(color))

/** A number and the words after it: at the largest size the words stay small beside it. */
@Composable
private fun Measured(node: Node, value: String, face: Face) {
    val big = node.size == "large"
    val color = face.palette.tone(node.tone)
    Row(verticalAlignment = Alignment.Bottom) {
        WidgetText(value, node.points(), color, if (big) FontWeight.Bold else FontWeight.Normal)
        node.unit?.let {
            val gap = if (it.startsWith("%")) 0.dp else 5.dp
            // No baselines in a widget: lift the small words by what the big digits hang below theirs.
            if (big) WidgetText(it, 14, face.palette.muted, modifier = GlanceModifier.padding(start = gap, bottom = 6.dp))
            else WidgetText(it, node.points(), color, modifier = GlanceModifier.padding(start = gap))
        }
    }
}

@Composable
private fun DatePiece(node: Node, face: Face) {
    val context = LocalContext.current
    val at = face.number(node.value).toLong()
    val words = when (node.style ?: "relative") {
        "days" -> {
            val zone = ZoneId.systemDefault()
            fun day(ms: Long) = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate()
            return Measured(node, format(ChronoUnit.DAYS.between(day(face.now), day(at)).toDouble()), face)
        }
        "date" -> DateUtils.formatDateTime(context, at, DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_NO_YEAR or DateUtils.FORMAT_ABBREV_MONTH)
        "time" -> DateFormat.getTimeFormat(context).format(at)
        // The system cuts 21 min 50 s to 21; the web preview rounds it to 22.
        else -> DateUtils.getRelativeTimeSpanString(if (at > face.now) at + 30_000 else at - 30_000, face.now, DateUtils.MINUTE_IN_MILLIS).toString()
    }
    WidgetText(words, node.points(), face.palette.tone(node.tone))
}

@Composable
private fun ListPiece(node: Node, face: Face) {
    val rows = (node.max as? JsonPrimitive)?.doubleOrNull?.toInt() ?: 3
    val end = node.note == "end"
    Column(GlanceModifier.fillMaxWidth()) {
        ModWidget.items(face.values[node.value ?: ""]).take(min(rows, MAX_CHILDREN)).forEachIndexed { i, item ->
            Row(GlanceModifier.fillMaxWidth().padding(top = if (i == 0) 0.dp else 6.dp), verticalAlignment = Alignment.CenterVertically) {
                when (node.marker ?: "dot") {
                    "none" -> {}
                    "circle" -> Box(GlanceModifier.padding(end = 8.dp)) { Icon(R.drawable.widget_ring, 14.dp, face.palette.accent) }
                    else -> Box(GlanceModifier.padding(end = 8.dp)) { Icon(R.drawable.widget_dot, 5.dp, face.palette.accent) }
                }
                Column(GlanceModifier.defaultWeight()) {
                    WidgetText(item.text, 14, face.palette.ink, if (item.note == null) FontWeight.Normal else FontWeight.Medium, node.lines ?: 1)
                    if (!end) item.note?.let { WidgetText(it, 12, face.palette.muted) }
                }
                if (end) item.note?.let { WidgetText(it, 12, face.palette.muted, modifier = GlanceModifier.padding(start = 4.dp)) }
            }
        }
    }
}

private fun Face.top(node: Node): Double = (node.max as? JsonPrimitive)?.let { if (it.isString) number(it.content) else it.doubleOrNull } ?: 0.0

private fun Face.share(node: Node): Float {
    val top = top(node)
    return if (top > 0) (number(node.value) / top).coerceIn(0.0, 1.0).toFloat() else 0f
}

private fun percent(share: Float): String = NumberFormat.getPercentInstance().format(share.toDouble())

/** Drawn in one colour with the faint part in its alpha, so the tint follows the phone's theme without a redraw. */
@Composable
private fun Drawing(width: Dp, height: Dp, label: String, color: ColorProvider, draw: Canvas.(Paint, Float) -> Unit) {
    val density = LocalContext.current.resources.displayMetrics.density
    val bitmap = createBitmap((width.value * density).roundToInt(), (height.value * density).roundToInt(), Bitmap.Config.ARGB_8888)
    Canvas(bitmap).draw(Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = Color.Black.toArgb() }, density)
    Image(ImageProvider(bitmap), label, GlanceModifier.width(width).height(height), colorFilter = ColorFilter.tint(color))
}

private const val FAINT = 46

@Composable
private fun Ring(node: Node, face: Face) {
    val share = face.share(node)
    Box(contentAlignment = Alignment.Center) {
        Drawing(68.dp, 68.dp, percent(share), face.palette.tone(node.tone ?: "accent")) { paint, density ->
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 7 * density
            val inset = 3.5f * density
            val far = width - inset
            paint.alpha = FAINT
            drawArc(inset, inset, far, far, 0f, 360f, false, paint)
            paint.alpha = 255
            drawArc(inset, inset, far, far, -90f, 360 * share, false, paint)
        }
        node.label?.let {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                WidgetText(format(face.number(it)), 20, face.palette.ink, FontWeight.Bold)
                node.unit?.let { unit -> WidgetText(unit, 10, face.palette.muted) }
            }
        }
    }
}

/** One dot per unit, a week to a line. */
@Composable
private fun Dots(node: Node, face: Face) {
    val count = face.top(node).roundToInt().coerceIn(0, 42)
    if (count == 0) return
    val share = face.share(node)
    val full = share * count
    val lines = (count + 6) / 7
    Drawing((7 * 18 + 6 * 5).dp, (lines * 18 + (lines - 1) * 5).dp, percent(share), face.palette.tone(node.tone ?: "accent")) { paint, density ->
        repeat(count) { i ->
            paint.alpha = if (i < full) 255 else 64
            drawCircle((i % 7 * 23 + 9) * density, (i / 7 * 23 + 9) * density, 9 * density, paint)
        }
    }
}
