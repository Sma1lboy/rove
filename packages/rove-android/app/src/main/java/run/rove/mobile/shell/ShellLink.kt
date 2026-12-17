package run.rove.mobile.shell

import kotlinx.serialization.Serializable
import java.io.ByteArrayOutputStream
import java.net.URI

enum class ShellLinkError { EMPTY, INVALID_URL, UNSUPPORTED_SCHEME, MISSING_TOKEN, UNKNOWN_PRESET }

class ShellLinkException(val error: ShellLinkError) : IllegalArgumentException(error.name)

/**
 * One paired computer: the rove-web page the shell loads. `url` carries the credential in its fragment
 * (`#token=…`, or the relay's `#code=…&token=…`), which browsers never send over HTTP; rove-web moves it
 * into its own storage and off the address bar. Stored encrypted in Android Keystore only.
 */
@Serializable
data class ShellComputer(val url: String, val name: String? = null) {
    private val parsed: URI? get() = runCatching { URI(url) }.getOrNull()

    val relayCode: String?
        get() = parsed?.rawFragment?.let { queryParam(it, "code") }?.takeIf { it.isNotEmpty() }

    val isRelay: Boolean get() = relayCode != null

    /** Host and port, never the fragment. */
    val origin: String
        get() {
            val u = parsed ?: return ""
            val scheme = u.scheme?.lowercase().orEmpty()
            val host = u.host.orEmpty()
            val port = if (u.port >= 0) ":${u.port}" else ""
            return "$scheme://$host$port"
        }

    /** Every relay link shares the relay's origin, so its pairing code tells the computers apart. */
    val id: String get() = relayCode?.let { "$origin#$it" } ?: origin

    val display: String
        get() {
            name?.takeIf { it.isNotBlank() }?.let { return it }
            val u = parsed ?: return url
            val host = u.host.orEmpty()
            val port = if (u.port >= 0) ":${u.port}" else ""
            return "$host$port"
        }
}

/**
 * Turns any link the bridge prints into the rove-web page to load:
 * - `http(s)://host[:port]/#token=…` — `rove --web`'s `open:` link (a bare address signs in in the page).
 * - `https://<relay>/#code=…&token=…` — `--preset relay`; loaded as is, the relay loader needs both.
 * - `ws(s)://host[:port]/?token=…[&preset=…]` — the `pair:` link / phone QR; same host, page served over http(s).
 * - `rove://pair?url=<percent-encoded any of the above>`.
 */
object ShellLink {
    private val allowedPresets = setOf("none", "tailscale", "cf", "relay")

    fun parse(input: String): ShellComputer {
        val text = input.trim()
        if (text.isEmpty()) throw ShellLinkException(ShellLinkError.EMPTY)
        val uri = try { URI(text) } catch (_: Exception) { throw ShellLinkException(ShellLinkError.INVALID_URL) }
        val scheme = uri.scheme?.lowercase() ?: throw ShellLinkException(ShellLinkError.INVALID_URL)
        if (scheme == "rove") {
            if (uri.host?.lowercase() != "pair") throw ShellLinkException(ShellLinkError.INVALID_URL)
            val inner = uri.rawQuery?.let { queryParam(it, "url") }
                ?: throw ShellLinkException(ShellLinkError.INVALID_URL)
            val innerScheme = runCatching { URI(inner.trim()).scheme?.lowercase() }.getOrNull()
            if (innerScheme == "rove") throw ShellLinkException(ShellLinkError.INVALID_URL)
            return parse(inner)
        }
        val host = uri.host
        if (host.isNullOrEmpty()) throw ShellLinkException(ShellLinkError.INVALID_URL)
        return when (scheme) {
            "http", "https" -> ShellComputer(url = text, name = null)
            "ws", "wss" -> {
                val rawQuery = uri.rawQuery.orEmpty()
                val token = queryParam(rawQuery, "token")
                if (token.isNullOrEmpty()) throw ShellLinkException(ShellLinkError.MISSING_TOKEN)
                val preset = queryParam(rawQuery, "preset")
                if (preset != null && preset.lowercase() !in allowedPresets) {
                    throw ShellLinkException(ShellLinkError.UNKNOWN_PRESET)
                }
                val webScheme = if (scheme == "wss") "https" else "http"
                val port = if (uri.port >= 0) ":${uri.port}" else ""
                ShellComputer(url = "$webScheme://$host$port/#token=$token", name = null)
            }
            else -> throw ShellLinkException(ShellLinkError.UNSUPPORTED_SCHEME)
        }
    }

    /** The link in a QR code, or null for any other code: every one that Rove draws carries a token. */
    fun scanned(text: String): String? =
        text.trim().takeIf { link -> runCatching { URI(parse(link).url).rawFragment?.let { queryParam(it, "token") } }.getOrNull()?.isNotEmpty() == true }

    fun sameOrigin(a: String, b: String): Boolean {
        val ua = runCatching { URI(a) }.getOrNull() ?: return false
        val ub = runCatching { URI(b) }.getOrNull() ?: return false
        val sa = ua.scheme?.lowercase() ?: return false
        val sb = ub.scheme?.lowercase() ?: return false
        val ha = ua.host?.lowercase() ?: return false
        val hb = ub.host?.lowercase() ?: return false
        return sa == sb && ha == hb && effectivePort(sa, ua.port) == effectivePort(sb, ub.port)
    }

    private fun effectivePort(scheme: String, port: Int): Int = when {
        port >= 0 -> port
        scheme == "http" -> 80
        scheme == "https" -> 443
        else -> -1
    }
}

/** Parses `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(...)` and `rgba(...)` CSS colours into packed ARGB ints. */
fun parseCssColor(css: String): Int? {
    val s = css.trim().lowercase()
    if (s.startsWith("#")) {
        val hex = s.substring(1)
        return when (hex.length) {
            3 -> {
                val r = hex.substring(0, 1).repeat(2).toIntOrNull(16) ?: return null
                val g = hex.substring(1, 2).repeat(2).toIntOrNull(16) ?: return null
                val b = hex.substring(2, 3).repeat(2).toIntOrNull(16) ?: return null
                (0xFF shl 24) or (r shl 16) or (g shl 8) or b
            }
            6 -> {
                val rgb = hex.toIntOrNull(16) ?: return null
                (0xFF shl 24) or rgb
            }
            8 -> {
                val r = hex.substring(0, 2).toIntOrNull(16) ?: return null
                val g = hex.substring(2, 4).toIntOrNull(16) ?: return null
                val b = hex.substring(4, 6).toIntOrNull(16) ?: return null
                val a = hex.substring(6, 8).toIntOrNull(16) ?: return null
                (a shl 24) or (r shl 16) or (g shl 8) or b
            }
            else -> null
        }
    }
    val rgb = Regex("""^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$""")
        .matchEntire(s) ?: return null
    val r = rgb.groupValues[1].toIntOrNull()?.coerceIn(0, 255) ?: return null
    val g = rgb.groupValues[2].toIntOrNull()?.coerceIn(0, 255) ?: return null
    val b = rgb.groupValues[3].toIntOrNull()?.coerceIn(0, 255) ?: return null
    val rawA = rgb.groupValues[4]
    val a = when {
        rawA.isEmpty() -> 255
        rawA.endsWith("%") -> ((rawA.dropLast(1).toFloatOrNull() ?: return null) * 2.55f).toInt().coerceIn(0, 255)
        else -> ((rawA.toFloatOrNull() ?: return null) * 255f).toInt().coerceIn(0, 255)
    }
    return (a shl 24) or (r shl 16) or (g shl 8) or b
}

/** Formats the `RoveApp/<build> (<model>; <deviceId>; <os>)` UA token matching rove-bridge's `roveAppOf`. */
fun formatRoveAppAgent(build: String, model: String, deviceId: String, osVersion: String): String {
    val safeBuild = build.trim().replace(Regex("""\s+"""), "").ifEmpty { "0" }
    val safeModel = model.trim().replace(Regex("""[^\w,]+"""), "_").trim('_').ifEmpty { "Android" }
    val safeDevice = deviceId.lowercase().filter { it in '0'..'9' || it in 'a'..'f' }.padEnd(8, '0')
    val safeOs = Regex("""\d+(?:\.\d+)*""").find(osVersion)?.value
    return if (safeOs != null) "RoveApp/$safeBuild ($safeModel; $safeDevice; $safeOs)"
    else "RoveApp/$safeBuild ($safeModel; $safeDevice)"
}

private fun queryParam(raw: String, name: String): String? {
    if (raw.isEmpty()) return null
    for (part in raw.split('&')) {
        if (part.isEmpty()) continue
        val eq = part.indexOf('=')
        val key = percentDecode(if (eq >= 0) part.substring(0, eq) else part)
        if (key == name) return if (eq >= 0) percentDecode(part.substring(eq + 1)) else ""
    }
    return null
}

private fun percentDecode(input: String): String {
    if ('%' !in input) return input
    val out = ByteArrayOutputStream(input.length)
    var i = 0
    while (i < input.length) {
        if (input[i] == '%' && i + 2 < input.length) {
            val hi = input[i + 1].digitToIntOrNull(16)
            val lo = input[i + 2].digitToIntOrNull(16)
            if (hi != null && lo != null) {
                out.write((hi shl 4) or lo)
                i += 3
                continue
            }
        }
        val bytes = input[i].toString().toByteArray(Charsets.UTF_8)
        out.write(bytes)
        i++
    }
    return out.toString(Charsets.UTF_8.name())
}
