/** @jsxImportSource @opentui/react */
import {
  type AppearanceChoice,
  type AppearanceSetting,
  type AppearanceSnapshot,
  themeSettingMode,
} from "@sma1lboy/rove-client/settings/appearance.ts"
import { writeUserTheme } from "@sma1lboy/rove-core/theme/install.ts"
import { type DetectedTerminalTheme, detectLocalTerminalThemes } from "@sma1lboy/rove-core/theme/terminal-detect.ts"
import {
  THEME_MODES,
  THEME_PICK_KEYS,
  type ThemeMode,
  themeSupportsMode,
} from "@sma1lboy/rove-core/theme/theme-data.ts"
import type { KVContext } from "../../context/kv"
import { addTheme, themePackageNames, themeSupporting, useTheme } from "../../context/theme"
import type { DialogContext } from "../../ui/dialog"
import { AppearancePicker } from "./appearance-picker"
import type { SettingsPrefs } from "./use-settings-prefs"

export function useAppearanceSettings(kv: KVContext, dialog: DialogContext, prefs: SettingsPrefs) {
  const theme = useTheme()
  const current: AppearanceSnapshot = {
    themeLight: theme.picks.light,
    themeDark: theme.picks.dark,
    themeMode: theme.modePreference,
    transparentBackground: theme.transparentBackground,
    focusAccent: theme.focusAccent,
    splitStyle: prefs.splitStyle(),
    railFoldStyle: prefs.railFoldStyle(),
    workingBorder: prefs.workingBorder(),
    taskColors: prefs.taskColors(),
    glyphSet: prefs.glyphSet(),
    colorblind: prefs.colorblind(),
    runningTitle: prefs.runningTitle(),
  }
  function pick(mode: ThemeMode, name: string): void {
    if (theme.set(mode, name)) kv.set(THEME_PICK_KEYS[mode], name)
  }
  function commit(choice: AppearanceChoice): void {
    switch (choice.kind) {
      case "themeLight":
        pick("light", choice.value)
        break
      case "themeDark":
        pick("dark", choice.value)
        break
      case "themeMode":
        theme.setMode(choice.value)
        kv.set("themeMode", choice.value)
        break
      case "transparent":
        theme.setTransparentBackground(choice.value)
        kv.set("transparentBackground", choice.value)
        break
      case "focusAccent":
        theme.setFocusAccent(choice.value)
        kv.set("focusAccent", choice.value)
        break
      case "splitStyle":
        prefs.selectSplitStyle(choice.value)
        break
      case "railFold":
        prefs.selectRailFoldStyle(choice.value)
        break
      case "workingBorder":
        prefs.selectWorkingBorder(choice.value)
        break
      case "taskColors":
        prefs.selectTaskColors(choice.value)
        break
      case "glyphSet":
        prefs.selectGlyphSet(choice.value)
        break
      case "colorblind":
        prefs.selectColorblind(choice.value)
        break
      case "runningTitle":
        prefs.selectRunningTitle(choice.value)
        break
    }
  }
  function importTerminal(detected: DetectedTerminalTheme): void {
    writeUserTheme(detected.themeName, detected.theme, true)
    addTheme(detected.themeName, detected.theme)
    for (const mode of THEME_MODES) if (themeSupportsMode(detected.theme, mode)) pick(mode, detected.themeName)
  }
  function open(setting: AppearanceSetting): void {
    const mode = themeSettingMode(setting)
    const terminalImports = mode ? detectLocalTerminalThemes() : undefined
    dialog.setSize("xlarge")
    dialog.push(() => (
      <AppearancePicker
        setting={setting}
        current={current}
        themes={(mode ? themeSupporting(mode) : theme.all()).slice().sort()}
        themePackages={themePackageNames()}
        terminalImports={terminalImports}
        onCommit={commit}
        onImportTerminal={importTerminal}
      />
    ))
  }
  return { current, open }
}
export type AppearanceSettings = ReturnType<typeof useAppearanceSettings>
