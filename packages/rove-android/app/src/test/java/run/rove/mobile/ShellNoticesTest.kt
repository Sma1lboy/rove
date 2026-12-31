package run.rove.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import run.rove.mobile.shell.PageNotice
import java.io.File

class ShellNoticesTest {
    private val web = File("../../rove-web/src")

    @Test fun aWaitingOrFailedSessionInterruptsAndAFinishedOneDoesNot() {
        val waiting = PageNotice.parse("""{"title":"Rove — Fix login","body":"Needs input","tag":"task:01ABC:needs_input","task":"01ABC"}""")!!
        assertEquals("Fix login", waiting.session)
        assertTrue(waiting.urgent)
        assertTrue(PageNotice.parse("""{"title":"Rove — a","tag":"task:1:error"}""")!!.urgent)
        assertFalse(PageNotice.parse("""{"title":"Rove — a","tag":"task:1:done"}""")!!.urgent)
        assertEquals("Rove — ", PageNotice.parse("""{"title":"Rove — "}""")!!.session)
        assertNull(PageNotice.parse("""{"title":""}"""))
        assertNull(PageNotice.parse("not json"))
    }

    @Test fun pageStillNamesItsNoticesTheWayTheAppReadsThem() {
        val push = File(web, "relay/web-push.ts").readText()
        assertTrue("the notice lost its tag or its session id", push.contains("tag: `task:\${taskId}:\${kind}`") && push.contains("data: { taskId }"))
        assertTrue("the title no longer starts with the app's name", push.contains("`${PageNotice.PREFIX}\${title}`"))
        val kinds = File("../../rove-core/src/lib/pure/notify-state.ts").readText()
        assertTrue("a kind was renamed", (PageNotice.URGENT + "done").all { kinds.contains("\"$it\"") })
        val script = File("src/main/assets/shell/notify.js").readText()
        assertTrue(script.contains("options?.data?.taskId") && script.contains("options?.tag"))
    }
}
