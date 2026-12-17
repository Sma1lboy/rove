package run.rove.mobile.widget

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.doubleOrNull
import run.rove.mobile.data.wireJson
import run.rove.mobile.shell.ShellComputer
import java.security.MessageDigest
import java.time.Instant
import java.time.ZoneId

/**
 * A widget a mod on a paired computer draws, as the page hands it over (rove-web `widget-feed.ts`, `keptOnPhone`).
 * The layout's rules live in rove-mod-sdk `widget.ts`; the computer has already checked them and left out every field
 * this phone was not allowed. Follows iOS `ModWidget.swift`.
 */
@Serializable
data class ModWidget(
    /** The computer's random name for "this widget on this phone". */
    val id: String,
    val title: String,
    /** The mod changed what it runs or shows, and waits to be allowed again. */
    val paused: Boolean = false,
    /** Epoch milliseconds; null until the computer has read it once. */
    val at: Double? = null,
    val expiresAt: Double? = null,
    val home: Face? = null,
    val lock: Face? = null,
    val lockOn: Boolean = false,
) {
    /** Layouts and colours stay JSON until drawn: one from a newer Rove must not cost the phone every other widget. */
    @Serializable
    data class Face(
        val layouts: Map<String, JsonElement> = emptyMap(),
        val values: Map<String, JsonElement> = emptyMap(),
        val colors: JsonElement? = null,
    )

    /** The author's own colours, `#rrggbb`. */
    @Serializable
    data class Colors(val background: String, val text: String, val accent: String)

    @Serializable
    data class Node(
        val type: String,
        val direction: String? = null,
        val gap: Int? = null,
        val align: String? = null,
        val children: List<Node> = emptyList(),
        val text: String? = null,
        val value: String? = null,
        val bold: Boolean = false,
        val size: String? = null,
        val tone: String? = null,
        val unit: String? = null,
        val name: String? = null,
        val style: String? = null,
        val shape: String? = null,
        val label: String? = null,
        val fill: String? = null,
        val lines: Int? = null,
        val marker: String? = null,
        val note: String? = null,
        /** `progress`: a field's name or a fixed number. `list`: how many rows. */
        val max: JsonElement? = null,
    ) {
        /** Every piece is one this build draws. */
        val known: Boolean
            get() = type in PIECES && (type != "symbol" || name in SYMBOLS) && (shape ?: "bar") in SHAPES && children.all { it.known }

        fun any(match: (Node) -> Boolean): Boolean = match(this) || children.any { it.any(match) }
    }

    data class Item(val text: String, val note: String?)

    enum class Size(val key: String) { SMALL("small"), MEDIUM("medium"), LARGE("large"), LOCK("lock") }

    /** What one widget on the screen shows at one moment. */
    sealed interface Shown {
        data class Drawn(val node: Node, val values: Map<String, JsonElement>, val colors: Colors?) : Shown
        enum class Note : Shown { STALE, WAITING, PAUSED, LOCK_OFF, MEDIUM_ONLY, UPDATE_ROVE, GONE, CHOOSE, NONE_YET }
    }

    fun shown(size: Size, now: Long): Shown {
        if (paused) return Shown.Note.PAUSED
        val lockSize = size == Size.LOCK
        if (lockSize && !lockOn) return Shown.Note.LOCK_OFF
        val face = (if (lockSize) lock else home).takeIf { at != null } ?: return Shown.Note.WAITING
        // An author may draw one Home screen size: a smaller layout also fits a bigger frame, never the other way round.
        val fits = when (size) {
            Size.LARGE -> listOf(Size.LARGE, Size.MEDIUM, Size.SMALL)
            Size.MEDIUM -> listOf(Size.MEDIUM, Size.SMALL)
            else -> listOf(size)
        }
        val layout = fits.firstNotNullOfOrNull { face.layouts[it.key] }
            ?: return if (lockSize) Shown.Note.LOCK_OFF else Shown.Note.MEDIUM_ONLY
        if (expiresAt != null && now >= expiresAt) return Shown.Note.STALE
        val node = runCatching { wireJson.decodeFromJsonElement<Node>(layout) }.getOrNull()?.takeIf { it.known }
            ?: return Shown.Note.UPDATE_ROVE
        val colors = face.colors?.let { runCatching { wireJson.decodeFromJsonElement<Colors>(it) }.getOrNull() }
        return Shown.Drawn(node, face.values, colors)
    }

    /**
     * When what is drawn next changes without a sync: midnight (days left), every so often for "in 2 hours", or the
     * moment the data gets too old. Null when nothing will.
     */
    fun nextChange(now: Long, zone: ZoneId = ZoneId.systemDefault()): Long? {
        val end = expiresAt?.toLong()?.takeIf { !paused && it > now } ?: return null
        val midnight = Instant.ofEpochMilli(now).atZone(zone).toLocalDate().plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val relative = listOfNotNull(home, lock).flatMap { it.layouts.values }
            .mapNotNull { runCatching { wireJson.decodeFromJsonElement<Node>(it) }.getOrNull() }
            .any { layout -> layout.any { it.type == "date" && (it.style ?: "relative") == "relative" } }
        return minOf(end, midnight, if (relative) now + RELATIVE_STEP_MS else Long.MAX_VALUE)
    }

    companion object {
        private val PIECES = setOf("stack", "spacer", "divider", "text", "metric", "symbol", "date", "list", "progress")
        private val SHAPES = setOf("bar", "ring", "dots")
        private const val RELATIVE_STEP_MS = 10 * 60_000L
        val SYMBOLS = setOf(
            "check", "star", "heart", "bell", "calendar", "clock", "drop", "leaf", "flame", "run", "book", "cart", "gift",
            "mail", "chat", "pin", "trophy",
        )

        fun number(value: JsonElement?): Double = (value as? JsonPrimitive)?.doubleOrNull ?: 0.0

        fun text(value: JsonElement?): String? = (value as? JsonPrimitive)?.takeIf { it.isString }?.content

        /** A list's rows: plain words, or words with a note beside them. */
        fun items(value: JsonElement?): List<Item> = (value as? JsonArray).orEmpty().mapNotNull { row ->
            if (row is JsonObject) text(row["text"])?.let { Item(it, text(row["note"])) } else text(row)?.let { Item(it, null) }
        }
    }
}

/** A widget and the computer it came from. `computer` is a hash: the id it is made from holds a relay pairing code. */
@Serializable
data class KeptModWidget(
    val computer: String,
    /** The computer's name, for telling two of the same widget apart when picking one. */
    val source: String,
    val widget: ModWidget,
) {
    companion object {
        fun key(computer: ShellComputer): String = MessageDigest.getInstance("SHA-256")
            .digest(computer.id.toByteArray(Charsets.UTF_8)).take(12).joinToString("") { "%02x".format(it) }

        /**
         * The page's message is everything one computer gives this phone: a widget it leaves out was turned off there.
         * One the computer has not read yet (it just started) keeps what the phone had. Old ones keep their place.
         */
        fun merged(fresh: List<ModWidget>, computer: String, source: String, kept: List<KeptModWidget>): List<KeptModWidget> {
            val new = fresh.toMutableList()
            val stayed = kept.mapNotNull { had ->
                if (had.computer != computer) return@mapNotNull had
                val at = new.indexOfFirst { it.id == had.widget.id }
                if (at < 0) return@mapNotNull null
                var next = new.removeAt(at)
                if (next.at == null && !next.paused) {
                    val old = had.widget
                    next = next.copy(home = old.home, at = old.at, expiresAt = old.expiresAt, lock = if (next.lockOn) old.lock else null)
                }
                KeptModWidget(computer, source, next)
            }
            return (stayed + new.map { KeptModWidget(computer, source, it) }).map {
                if (it.widget.paused) it.copy(widget = it.widget.copy(home = null, lock = null, at = null, expiresAt = null)) else it
            }
        }
    }
}
