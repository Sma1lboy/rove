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
        val tabs = File("../../rove-web/src/ui/phone/phone.tsx").readText()
        assertTrue("phone tab bar lost the marks Back reads", listOf("data-phone-tabs", "data-tab={tab.id}", "aria-current={tab.active ? \"page\"").all(tabs::contains))
        assertTrue("Sessions tab renamed", File("../../rove-web/src/rail/rail-phone.tsx").readText().contains("sessions: () =>"))
        assertTrue(SHELL_BACK_SCRIPT.contains("[data-tab=\"sessions\"]") && SHELL_BACK_SCRIPT.contains(":not([data-tab=\"sessions\"])"))
        assertTrue(SHELL_BACK_SCRIPT.contains("[data-nav=\"back\"]") && SHELL_BACK_SCRIPT.contains("'Escape'"))
    }
}
