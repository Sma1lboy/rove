package run.rove.mobile

import org.junit.Assert.*
import org.junit.Test
import run.rove.mobile.shell.PairCode
import run.rove.mobile.shell.PairPage
import run.rove.mobile.shell.ShellComputer
import run.rove.mobile.shell.ShellLink
import java.io.File

class PairCodeTest {
    @Test fun approvedComputerBecomesARelayLinkTheShellOpens() {
        val link = PairCode.link(PairPage(server = "https://relay.example.dev", code = "room_1-x", token = "tok_-9"))!!
        val computer = ShellLink.parse(link)
        assertEquals("room_1-x", computer.relayCode)
        assertEquals("https://relay.example.dev", computer.origin)
        assertTrue(link.endsWith("&token=tok_-9"))
    }

    @Test fun statusReportsAndOddServersAreNotLinks() {
        assertNull(PairCode.link(PairPage(text = "Looking for the computer", busy = true)))
        assertNull(PairCode.link(PairPage(server = "javascript:alert(1)", code = "c", token = "t")))
        assertNull(PairCode.link(PairPage(server = "https://relay.example.dev", code = "c", token = "")))
    }

    @Test fun typedCodeKeepsEightLettersAndDigits() {
        assertEquals("AB12CD34", PairCode.typed("ab12-cd34xyz"))
        assertEquals("AB12-CD34", PairCode.shown("ab12cd34"))
        assertEquals("AB1", PairCode.shown("ab-1"))
        assertFalse(PairCode.submit("');alert(1);('").contains("alert(1);"))
    }

    @Test fun relayIsTheOpenComputersOwnElseTheHostedOne() {
        assertEquals(PairCode.HOSTED_RELAY, PairCode.relay(null))
        assertEquals(PairCode.HOSTED_RELAY, PairCode.relay(ShellComputer("http://192.168.1.5:7878/#token=t")))
        assertEquals("https://my.relay.dev", PairCode.relay(ShellComputer("https://my.relay.dev/#code=c&token=t")))
    }

    @Test fun loaderPageStillHasWhatTheScriptReads() {
        val web = File("../../rove-web")
        val source = listOf("src/relay/relay-shell.ts", "src/machines/computers.ts", "scripts/build-relay-shell.ts")
            .joinToString("\n") { File(web, it).readText() }
        PairCode.PAGE_CONTRACT.forEach { assertTrue("rove-web no longer has $it", source.contains("\"$it\"") || source.contains("id=\"$it\"")) }
    }
}
