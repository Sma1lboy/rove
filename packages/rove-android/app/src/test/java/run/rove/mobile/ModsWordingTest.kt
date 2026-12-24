package run.rove.mobile

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test

class ModsWordingTest {
    private fun shown(folder: String) = File("src/main/res/$folder").listFiles { f -> f.name.startsWith("strings") }.orEmpty()
        .flatMap { file -> Regex("<(string|item)\\b[^>]*>(.*?)</\\1>", RegexOption.DOT_MATCHES_ALL).findAll(file.readText()).map { it.groupValues[2] } }
        .also { check(it.size > 100) }

    @Test fun englishSaysMod() = assertEquals(emptyList<String>(), shown("values").filter { Regex("plugin", RegexOption.IGNORE_CASE) in it })

    @Test fun chineseSaysMozu() =
        assertEquals(emptyList<String>(), shown("values-zh").filter { Regex("plugin|插件|(?<!rove )\\bmod", RegexOption.IGNORE_CASE) in it })
}
