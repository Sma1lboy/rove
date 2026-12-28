package run.rove.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import run.rove.mobile.shell.linkWords
import java.io.File

class ShellBackTest {
    private val ui = File("../../rove-ui/src")
    private val web = File("../../rove-web/src")
    private val back = File("src/main/assets/shell/back.js").readText()

    @Test fun pageStillOffersWhatBackPresses() {
        assertTrue("NavButton lost data-nav", File(ui, "phone.tsx").readText().contains("data-nav={props.kind}"))
        assertTrue("Sheet no longer closes on Escape", File(ui, "sheet.tsx").readText().contains("e.key !== \"Escape\""))
        val tabs = File(web, "ui/phone/phone.tsx").readText()
        assertTrue("phone tab bar lost the marks Back reads", listOf("data-phone-tabs", "data-tab={tab.id}", "aria-current={tab.active ? \"page\"").all(tabs::contains))
        assertTrue("Sessions tab renamed", File(web, "rail/rail-phone.tsx").readText().contains("sessions: () =>"))
        assertTrue(back.contains("[data-tab=\"sessions\"]") && back.contains(":not([data-tab=\"sessions\"])"))
        assertTrue(back.contains("[data-nav=\"back\"]") && back.contains("\"Escape\""))
    }

    @Test fun pageStillFollowsAFingerFromTheEdge() {
        val swipe = File(web, "shell/back/back-swipe.ts").readText()
        assertTrue("the page no longer slides with --back-x", swipe.contains("setProperty(\"--back-x\"") && back.contains("--back-x"))
        assertTrue("the page no longer marks what slides", swipe.contains("dataset.backPanel") && back.contains("[data-back-panel]"))
        assertTrue("the workspace moved", swipe.contains("\".app > main\"") && back.contains("\".app > main\""))
        assertTrue("a short quick swipe no longer completes", swipe.contains("dx >= 40 && ms < 250"))
    }

    @Test fun aLinkIsNamedByItsSiteFirst() {
        assertEquals("github.com" to "/Sma1lboy/rove", linkWords("https://www.github.com/Sma1lboy/rove"))
        assertEquals("example.com" to null, linkWords("https://example.com/"))
        assertEquals("data@example.com" to null, linkWords("mailto:data@example.com"))
    }
}
