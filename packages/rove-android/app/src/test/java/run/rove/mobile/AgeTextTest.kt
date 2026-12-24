package run.rove.mobile

import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized
import run.rove.mobile.ui.AgeWords

@RunWith(Parameterized::class)
class AgeTextTest(private val lang: String, private val ago: List<String>, private val ahead: String) {
    companion object {
        @JvmStatic @Parameterized.Parameters(name = "{0}") fun langs() = listOf(
            arrayOf("en", listOf("1s ago", "5s ago", "5m ago", "3h ago", "28d ago"), "in 2h"),
            arrayOf("zh", listOf("1 秒前", "5 秒前", "5 分钟前", "3 小时前", "28 天前"), "2 小时后"))
    }

    @get:Rule val paparazzi = Paparazzi(deviceConfig = DeviceConfig.PIXEL_5.copy(locale = lang))
    private fun AgeWords.shown() = paparazzi.context.getString(text, count)

    @Test fun agesInSentencesAreSpelledOutInChinese() {
        assertEquals(ago, listOf(-5_000.0, 5_000.0, 300_000.0, 10_800_000.0, 28 * 86_400_000.0).map { AgeWords.ago(it).shown() })
        assertEquals(ahead, AgeWords.ahead(7_200_000.0).shown())
    }

    @Test fun aConfirmNeverOffersTheSameWordTwice() {
        val words = listOf(R.string.app_cancel, R.string.engines_switch_off, R.string.engines_switch_on, R.string.app_close).map(paparazzi.context::getString)
        assertEquals(words, words.distinct())
    }
}
