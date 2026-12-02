package run.rove.mobile

import org.junit.Assert.*
import org.junit.Test
import run.rove.mobile.domain.*

class ReleaseNotesGroupingTest {
    private val pr =
        "[#2531](https://github.com/Sma1lboy/rove/pull/2531) [`b5e337b`](https://github.com/Sma1lboy/rove/commit/b5e337b)"

    @Test fun groupsAndroidOwnScopesFirstAndFoldsOtherClients() {
        val body = listOf(
            "### Patch Changes",
            "",
            "- $pr **web** Desktop Chat view. — [@Sma1lboy](https://github.com/Sma1lboy)",
            "",
            "- $pr **android** Reconnect after sleep. — [@Sma1lboy](https://github.com/Sma1lboy)",
            "",
            "- $pr **tui · daemon** Cleanup idle PTYs. — [@Sma1lboy](https://github.com/Sma1lboy)",
            "",
            "- $pr **ios** Pair several Macs. — [@Sma1lboy](https://github.com/Sma1lboy)",
            "",
            "- $pr Untagged fix.",
        ).joinToString("\n")

        val grouped = ReleaseNotesGrouping.group(body)
        assertFalse(grouped.hasSignificantBump)
        assertTrue(grouped.hasScopedEntries)
        assertEquals(3, grouped.ownCount)
        assertEquals(2, grouped.otherCount)
        assertNull(grouped.own.single().heading)
        assertEquals(
            listOf(NoteScope.ANDROID to 1, NoteScope.DAEMON to 1, NoteScope.OTHER to 1),
            grouped.own.single().sections.map { it.scope to it.count },
        )
        assertEquals("#2531 Reconnect after sleep.", grouped.own.single().sections[0].entries.single())
        assertEquals(
            listOf(NoteScope.IOS to 1, NoteScope.WEB to 1),
            grouped.other.single().sections.map { it.scope to it.count },
        )
    }

    @Test fun keepsBumpHeadingsWhenReleaseHasMinorChanges() {
        val body = listOf(
            "### Minor Changes",
            "",
            "- $pr **android** New terminal toolbar.",
            "",
            "### Patch Changes",
            "",
            "- $pr **web** Fix scroll jump.",
        ).joinToString("\n")

        val grouped = ReleaseNotesGrouping.group(body)
        assertTrue(grouped.hasSignificantBump)
        assertEquals(listOf("Minor Changes"), grouped.own.map { it.heading })
        assertEquals(listOf("Patch Changes"), grouped.other.map { it.heading })
    }

    @Test fun flagsUntaggedChinesePatchReleaseWithoutScopeHeadings() {
        val body = "### 补丁更新\n\n- $pr 第一条。\n\n- $pr 第二条。"
        val grouped = ReleaseNotesGrouping.group(body)
        assertFalse(grouped.hasSignificantBump)
        assertFalse(grouped.hasScopedEntries)
        assertEquals(2, grouped.ownCount)
        assertEquals(0, grouped.otherCount)
    }
}
