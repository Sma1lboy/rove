package run.rove.mobile

import kotlinx.serialization.decodeFromString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import run.rove.mobile.data.wireJson
import run.rove.mobile.widget.KeptModWidget
import run.rove.mobile.widget.ModWidget
import run.rove.mobile.widget.ModWidget.Shown
import run.rove.mobile.widget.ModWidget.Size
import run.rove.mobile.widget.SessionsSnapshot
import java.time.ZoneId

class ModWidgetTest {
    private val small = """{"type":"stack","children":[{"type":"metric","value":"open"}]}"""

    private fun widget(id: String = "a", layouts: String = """"small":$small""", more: String = "") =
        wireJson.decodeFromString<ModWidget>("""{"id":"$id","title":"To do","at":1000,"expiresAt":9000,"home":{"layouts":{$layouts},"values":{"open":3}}$more}""")

    @Test
    fun aWidgetShowsItsLayoutOrSaysWhyNot() {
        assertTrue(widget().shown(Size.SMALL, 2000) is Shown.Drawn)
        assertTrue("a small layout also fits a bigger frame", widget().shown(Size.LARGE, 2000) is Shown.Drawn)
        assertEquals(Shown.Note.MEDIUM_ONLY, widget(layouts = """"medium":$small""").shown(Size.SMALL, 2000))
        assertEquals(Shown.Note.STALE, widget().shown(Size.SMALL, 9000))
        assertEquals(Shown.Note.LOCK_OFF, widget().shown(Size.LOCK, 2000))
        assertEquals(Shown.Note.WAITING, widget().copy(at = null).shown(Size.SMALL, 2000))
        assertEquals(Shown.Note.PAUSED, widget().copy(paused = true).shown(Size.SMALL, 2000))
    }

    @Test
    fun aPieceFromANewerRoveAsksForAnUpdateAndCostsNoOtherWidget() {
        val newer = widget(layouts = """"small":{"type":"stack","children":[{"type":"hologram"}]}""", more = ""","somethingNew":1""")
        assertEquals(Shown.Note.UPDATE_ROVE, newer.shown(Size.SMALL, 2000))
        assertEquals(Shown.Note.UPDATE_ROVE, widget(layouts = """"small":"not a layout"""").shown(Size.SMALL, 2000))
    }

    @Test
    fun aComputersListReplacesItsOwnWidgetsOnly() {
        val kept = KeptModWidget.merged(listOf(widget("a"), widget("b")), "mac", "Mac", listOf(KeptModWidget("deck", "Deck", widget("c"))))
        val unread = widget("a").copy(at = null, home = null)
        val next = KeptModWidget.merged(listOf(unread), "mac", "Mac", kept)
        assertEquals("b was turned off on the Mac", listOf("c", "a"), next.map { it.widget.id })
        assertTrue("a computer that just started keeps what the phone had", next.last().widget.shown(Size.SMALL, 2000) is Shown.Drawn)
        val paused = KeptModWidget.merged(listOf(widget("a").copy(paused = true)), "mac", "Mac", next).last().widget
        assertNull("a paused widget keeps no data", paused.home)
    }

    @Test
    fun relativeDatesAndMidnightMoveOnWithoutASync() {
        val utc = ZoneId.of("UTC")
        val day = 86_400_000L
        val long = widget().copy(expiresAt = 10.0 * day)
        assertEquals(day, long.nextChange(2000, utc))
        val dated = widget(layouts = """"small":{"type":"date","value":"due"}""").copy(expiresAt = 10.0 * day)
        assertEquals(602_000L, dated.nextChange(2000, utc))
        assertEquals("the data gets too old first", 9000L, widget().nextChange(2000, utc))
        assertNull(widget().nextChange(9000, utc))
    }

    @Test
    fun sessionsThatWaitOnYouComeFirst() {
        val body = """[{"id":"1","title":"A","state":"running"},{"id":"2","title":"B","state":"error"},{"id":"3","title":"C","state":"needs","project":"web"}]"""
        assertEquals(listOf("3", "2", "1"), SessionsSnapshot.parse(body, "mac", "Mac", 0)?.sessions?.map { it.id })
        assertNull(SessionsSnapshot.parse("{}", "mac", "Mac", 0))
    }
}
