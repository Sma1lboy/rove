package run.rove.mobile.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import kotlinx.serialization.json.decodeFromJsonElement
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized
import run.rove.mobile.R
import run.rove.mobile.data.*
import run.rove.mobile.domain.*

@RunWith(Parameterized::class)
class ModShots(private val lang: String) {
    companion object { @JvmStatic @Parameterized.Parameters fun langs() = listOf("en", "zh") }
    @get:Rule val paparazzi = Paparazzi(deviceConfig = DeviceConfig.PIXEL_5.copy(locale = lang), theme = "android:style/Theme.Material.Light.NoActionBar")

    private val plugins by lazy {
        val raw = checkNotNull(javaClass.classLoader?.getResourceAsStream("demo-fixture.json")).bufferedReader().use { it.readText() }
        wireJson.decodeFromJsonElement<PluginsPayload>(DemoFixture(raw).answer("plugins.list")).plugins
    }
    private val builtin = listOf(
        BuiltinMod("kanban", "Kanban", "A board of your sessions.", true),
        BuiltinMod("issues", "Issues", "GitHub issues of the workspace.", false))

    private fun shot(name: String, page: @Composable () -> Unit) = paparazzi.snapshot("$name-$lang") { RoveTheme(dark = false) { page() } }

    @Composable private fun Mods(rows: List<PluginInfo>) = SettingsPage(stringResource(R.string.plugins_title), {}) {
        EngineSettingsGroup { builtin.forEachIndexed { i, mod -> if (i > 0) SettingsDivider(); BuiltinModRow(mod) {} } }
        if (rows.isEmpty()) EmptyState(stringResource(R.string.plugins_empty_title), stringResource(R.string.plugins_empty_detail))
        else EngineSettingsGroup { rows.forEachIndexed { i, plugin -> if (i > 0) SettingsDivider(); PluginRow(plugin) {} } }
        Hint(stringResource(R.string.plugins_hint_install))
    }

    @Test fun mods() = shot("mods") { Mods(plugins) }
    @Test fun empty() = shot("empty") { Mods(emptyList()) }
    @Test fun settings() = shot("settings") {
        SettingsPage(stringResource(R.string.settings_title), {}) {
            Column(Modifier.fillMaxWidth().tile()) {
                SettingsRow(stringResource(R.string.settings_engines)) {}
                SettingsDivider()
                SettingsRow(stringResource(R.string.settings_plugins), stringResource(R.string.settings_plugins_on, 2)) {}
            }
            Hint(stringResource(R.string.settings_about_mac_side))
            Hint(stringResource(R.string.create_hint_engines_only))
        }
    }
}
