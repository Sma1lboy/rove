package run.rove.mobile.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import run.rove.mobile.R

internal data class AgeWords(val text: Int, val count: Int) {
    companion object {
        fun ago(ms: Double) = pick(ms, R.string.age_ago_s, R.string.age_ago_m, R.string.age_ago_h, R.string.age_ago_d)
        fun ahead(ms: Double) = pick(ms, R.string.age_in_s, R.string.age_in_m, R.string.age_in_h, R.string.age_in_d)

        private fun pick(ms: Double, seconds: Int, minutes: Int, hours: Int, days: Int): AgeWords {
            val s = (ms / 1000).toInt()
            return when {
                s < 60 -> AgeWords(seconds, maxOf(s, 1))
                s < 3600 -> AgeWords(minutes, s / 60)
                s < 86400 -> AgeWords(hours, s / 3600)
                else -> AgeWords(days, s / 86400)
            }
        }
    }
}

@Composable internal fun agoText(ms: Double) = AgeWords.ago(ms).let { stringResource(it.text, it.count) }
@Composable internal fun aheadText(ms: Double) = AgeWords.ahead(ms).let { stringResource(it.text, it.count) }
@Composable internal fun sinceText(atMs: Double, nowMs: Long) = if (atMs > 0) agoText(nowMs - atMs) else null
