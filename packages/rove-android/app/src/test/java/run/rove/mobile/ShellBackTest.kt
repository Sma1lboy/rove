package run.rove.mobile

import org.junit.Assert.assertTrue
import org.junit.Test
import run.rove.mobile.shell.SHELL_BACK_SCRIPT
import java.io.File

class ShellBackTest {
    @Test fun pageStillOffersWhatBackPresses() {
        val ui = File("../../rove-ui/src")
        assertTrue("NavButton lost data-nav", File(ui, "phone.tsx").readText().contains("data-nav={props.kind}"))
        assertTrue("Sheet no longer closes on Escape", File(ui, "sheet.tsx").readText().contains("e.key !== \"Escape\""))
        assertTrue(SHELL_BACK_SCRIPT.contains("[data-nav=\"back\"]") && SHELL_BACK_SCRIPT.contains("'Escape'"))
    }
}
