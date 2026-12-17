package run.rove.mobile

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test
import run.rove.mobile.shell.*
import java.net.URLEncoder

/** Mirrors iOS `ShellLinkTests.swift`: every link shape the bridge prints opens the right rove-web page. */
class ShellLinkTest {
    private val token = "abcDEF123_-abcDEF123_-abcDEF123_-abcDEF123_-"

    private fun page(link: String): String = ShellLink.parse(link).url

    @Test fun webLinksLoadAsIs() {
        assertEquals("http://127.0.0.1:7878/#token=$token", page("http://127.0.0.1:7878/#token=$token"))
        assertEquals("https://rove.example.com/#token=$token", page("https://rove.example.com/#token=$token"))
        assertEquals("http://[fd7a:115c::1]:7878/#token=$token", page("http://[fd7a:115c::1]:7878/#token=$token"))
        assertEquals("http://mac.local:7878/", page("  http://mac.local:7878/\n"))
    }

    @Test fun relayLinkKeepsCodeAndToken() {
        val link = "https://relay.example.workers.dev/#code=CODE_1-x&token=$token"
        val computer = ShellLink.parse(link)
        assertEquals(link, computer.url)
        assertEquals("CODE_1-x", computer.relayCode)
        assertTrue(computer.isRelay)
    }

    @Test fun socketPairLinksBecomePageOnSameHost() {
        assertEquals("http://192.168.1.5:7878/#token=$token", page("ws://192.168.1.5:7878/?token=$token"))
        assertEquals("http://100.64.0.1:7878/#token=$token", page("ws://100.64.0.1:7878/?token=$token&preset=tailscale"))
        assertEquals("https://mac.tail1234.ts.net/#token=$token", page("wss://mac.tail1234.ts.net/?preset=tailscale&token=$token"))
        assertEquals("https://rove.example.com/#token=$token", page("wss://rove.example.com/?token=$token&preset=cf"))
        assertEquals("https://relay.example.com/#token=$token", page("wss://relay.example.com/?token=$token&preset=relay"))
    }

    @Test fun roveDeepLinkWrapsAnyShape() {
        fun wrap(s: String) = "rove://pair?url=${URLEncoder.encode(s, "UTF-8")}"
        assertEquals("http://h:1/#token=$token", page(wrap("ws://h:1/?token=$token")))
        assertEquals("https://r.dev/#code=c&token=$token", page(wrap("https://r.dev/#code=c&token=$token")))
        assertEquals("https://mac.local:7878/#token=$token", page(wrap("https://mac.local:7878/#token=$token")))
    }

    @Test fun oneEntryPerOrigin() {
        val a = ShellLink.parse("ws://h:1/?token=$token")
        val b = ShellLink.parse("http://h:1/#token=other")
        assertEquals(a.id, b.id)
        assertNotEquals(a.id, ShellLink.parse("http://h:2/").id)
        assertEquals("h:1", a.display)
        assertFalse(a.isRelay)
    }

    @Test fun computersBehindOneRelayAreSeparateEntries() {
        val home = ShellLink.parse("https://relay.example/#code=aaa&token=t1")
        val work = ShellLink.parse("https://relay.example/#code=bbb&token=t2")
        assertNotEquals(home.id, work.id)
        assertEquals(home.id, ShellLink.parse("https://relay.example/#code=aaa&token=t3").id)
    }

    @Test fun namedComputerShowsItsName() {
        val c = ShellLink.parse("https://relay.example/#code=aaa&token=t1").copy(name = "studio-mac")
        assertEquals("studio-mac", c.display)
    }

    @Test fun rejections() {
        fun error(s: String): ShellLinkError? = try {
            ShellLink.parse(s); null
        } catch (e: ShellLinkException) {
            e.error
        }
        assertEquals(ShellLinkError.EMPTY, error("   "))
        assertEquals(ShellLinkError.MISSING_TOKEN, error("ws://h:1/"))
        assertEquals(ShellLinkError.UNKNOWN_PRESET, error("ws://h:1/?token=$token&preset=bogus"))
        assertEquals(ShellLinkError.UNSUPPORTED_SCHEME, error("ftp://h/"))
        assertEquals(ShellLinkError.INVALID_URL, error("http:///#token=x"))
        assertEquals(ShellLinkError.INVALID_URL, error("rove://other?url=x"))
        assertEquals(ShellLinkError.INVALID_URL, error("rove://pair?url=rove%3A%2F%2Fpair"))
    }

    @Test fun sameOriginNormalizesDefaultPortsAndCase() {
        assertTrue(ShellLink.sameOrigin("https://Example.COM:443/path", "https://example.com/other"))
        assertTrue(ShellLink.sameOrigin("http://host:80/", "http://host/"))
        assertFalse(ShellLink.sameOrigin("http://host:7878/", "http://host:7879/"))
        assertFalse(ShellLink.sameOrigin("http://host/", "https://host/"))
    }

    @Test fun cssColorParsing() {
        assertEquals(0xFF141413.toInt(), parseCssColor("#141413"))
        assertEquals(0xFFFAF9F5.toInt(), parseCssColor("rgb(250, 249, 245)"))
        assertEquals(0x8000FF00.toInt(), parseCssColor("rgba(0, 255, 0, 0.502)"))
        assertEquals(0xFFFFFFFF.toInt(), parseCssColor("#fff"))
        assertNull(parseCssColor("transparent"))
    }

    @Test fun userAgentMatchesBridgeRegex() {
        val bridgeRegex = Regex("""\bRoveApp/(\S+) \(([\w,]+); ([0-9a-f]{8,})(?:; ([\d.]+))?\)""")
        val ua = formatRoveAppAgent("42", "Pixel 8 Pro", "a1b2c3d4", "15")
        val m = bridgeRegex.find(ua)
        assertNotNull("UA should match roveAppOf: $ua", m)
        assertEquals("42", m!!.groupValues[1])
        assertEquals("Pixel_8_Pro", m.groupValues[2])
        assertEquals("a1b2c3d4", m.groupValues[3])
        assertEquals("15", m.groupValues[4])
    }

    @Test fun aScannedCodeIsALinkOnlyWhenRoveDrewIt() {
        assertEquals("http://10.0.0.2:7878/#token=a", ShellLink.scanned(" http://10.0.0.2:7878/#token=a\n"))
        assertEquals("https://relay.example/#code=x&token=a", ShellLink.scanned("https://relay.example/#code=x&token=a"))
        assertEquals("rove://pair?url=ws%3A%2F%2Fmac%3A7878%2F%3Ftoken%3Da", ShellLink.scanned("rove://pair?url=ws%3A%2F%2Fmac%3A7878%2F%3Ftoken%3Da"))
        for (other in listOf("", "https://example.com/menu", "http://10.0.0.2:7878/#token=", "WIFI:S:home;T:WPA;P:x;;")) assertNull(other, ShellLink.scanned(other))
    }

    @Test fun anyAnswerMeansTheComputerIsBack() = runBlocking {
        val server = MockWebServer().apply { enqueue(MockResponse().setResponseCode(503)); start() }
        val origin = server.url("/").toString().removeSuffix("/")
        assertTrue(answers(origin))
        assertEquals("HEAD", server.takeRequest().method)
        server.shutdown()
        assertFalse(answers(origin))
    }
}
