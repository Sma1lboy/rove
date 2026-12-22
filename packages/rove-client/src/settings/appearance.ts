import { COLORBLIND_MODES, type ColorblindMode } from "@sma1lboy/rove-core/state/prefs/colorblind.ts"
import { GLYPH_SET_NAMES, type GlyphSetName } from "@sma1lboy/rove-core/state/prefs/glyph-set.ts"
import { RUNNING_TITLES, type RunningTitle } from "@sma1lboy/rove-core/state/prefs/running-title.ts"
import { SPLIT_STYLES, type SplitStyle } from "@sma1lboy/rove-core/state/prefs/split-style.ts"
import { TASK_COLORS, type TaskColors } from "@sma1lboy/rove-core/state/prefs/task-colors.ts"
import { WORKING_BORDERS, type WorkingBorder } from "@sma1lboy/rove-core/state/prefs/working-border.ts"
import {
  type FocusAccentSlot,
  THEME_MODE_PREFERENCES,
  type ThemeMode,
  type ThemeModePreference,
} from "@sma1lboy/rove-core/theme/theme-data.ts"

export type CollapsedRailStyle = "hairline" | "glyphs" | "initials"

export const APPEARANCE_SETTINGS = [
  "themeMode",
  "themeLight",
  "themeDark",
  "transparent",
  "focusAccent",
  "splitStyle",
  "railFold",
  "workingBorder",
  "taskColors",
  "glyphSet",
  "colorblind",
  "runningTitle",
] as const
export type AppearanceSetting = (typeof APPEARANCE_SETTINGS)[number]

export type AppearanceSnapshot = {
  themeLight: string
  themeDark: string
  themeMode: ThemeModePreference
  transparentBackground: boolean
  focusAccent: FocusAccentSlot
  splitStyle: SplitStyle
  railFoldStyle: CollapsedRailStyle
  workingBorder: WorkingBorder
  taskColors: TaskColors
  glyphSet: GlyphSetName
  colorblind: ColorblindMode
  runningTitle: RunningTitle
}
export type AppearanceChoice =
  | { kind: "themeLight"; value: string }
  | { kind: "themeDark"; value: string }
  | { kind: "themeMode"; value: ThemeModePreference }
  | { kind: "transparent"; value: boolean }
  | { kind: "focusAccent"; value: FocusAccentSlot }
  | { kind: "splitStyle"; value: SplitStyle }
  | { kind: "railFold"; value: CollapsedRailStyle }
  | { kind: "workingBorder"; value: WorkingBorder }
  | { kind: "taskColors"; value: TaskColors }
  | { kind: "glyphSet"; value: GlyphSetName }
  | { kind: "colorblind"; value: ColorblindMode }
  | { kind: "runningTitle"; value: RunningTitle }

export function appearanceChoices(setting: AppearanceSetting, themes: readonly string[]): AppearanceChoice[] {
  switch (setting) {
    case "themeLight":
    case "themeDark":
      return themes.map((value) => ({ kind: setting, value }))
    case "themeMode":
      return THEME_MODE_PREFERENCES.map((value) => ({ kind: setting, value }))
    case "transparent":
      return [false, true].map((value) => ({ kind: setting, value }))
    case "focusAccent":
      return (["primary", "success", "info"] as const).map((value) => ({ kind: setting, value }))
    case "splitStyle":
      return SPLIT_STYLES.map((value) => ({ kind: setting, value }))
    case "railFold":
      return (["glyphs", "initials", "hairline"] as const).map((value) => ({ kind: setting, value }))
    case "workingBorder":
      return WORKING_BORDERS.map((value) => ({ kind: setting, value }))
    case "taskColors":
      return TASK_COLORS.map((value) => ({ kind: setting, value }))
    case "glyphSet":
      return GLYPH_SET_NAMES.map((value) => ({ kind: setting, value }))
    case "colorblind":
      return COLORBLIND_MODES.map((value) => ({ kind: setting, value }))
    case "runningTitle":
      return RUNNING_TITLES.map((value) => ({ kind: setting, value }))
  }
}

export function applyAppearanceChoice(current: AppearanceSnapshot, choice: AppearanceChoice): AppearanceSnapshot {
  switch (choice.kind) {
    case "themeLight":
      return { ...current, themeLight: choice.value }
    case "themeDark":
      return { ...current, themeDark: choice.value }
    case "themeMode":
      return { ...current, themeMode: choice.value }
    case "transparent":
      return { ...current, transparentBackground: choice.value }
    case "focusAccent":
      return { ...current, focusAccent: choice.value }
    case "splitStyle":
      return { ...current, splitStyle: choice.value }
    case "railFold":
      return { ...current, railFoldStyle: choice.value }
    case "workingBorder":
      return { ...current, workingBorder: choice.value }
    case "taskColors":
      return { ...current, taskColors: choice.value }
    case "glyphSet":
      return { ...current, glyphSet: choice.value }
    case "colorblind":
      return { ...current, colorblind: choice.value }
    case "runningTitle":
      return { ...current, runningTitle: choice.value }
  }
}

export function currentAppearanceChoice(current: AppearanceSnapshot, setting: AppearanceSetting): AppearanceChoice {
  switch (setting) {
    case "themeLight":
      return { kind: setting, value: current.themeLight }
    case "themeDark":
      return { kind: setting, value: current.themeDark }
    case "themeMode":
      return { kind: setting, value: current.themeMode }
    case "transparent":
      return { kind: setting, value: current.transparentBackground }
    case "focusAccent":
      return { kind: setting, value: current.focusAccent }
    case "splitStyle":
      return { kind: setting, value: current.splitStyle }
    case "railFold":
      return { kind: setting, value: current.railFoldStyle }
    case "workingBorder":
      return { kind: setting, value: current.workingBorder }
    case "taskColors":
      return { kind: setting, value: current.taskColors }
    case "glyphSet":
      return { kind: setting, value: current.glyphSet }
    case "colorblind":
      return { kind: setting, value: current.colorblind }
    case "runningTitle":
      return { kind: setting, value: current.runningTitle }
  }
}

export function themeSettingMode(setting: AppearanceSetting): ThemeMode | null {
  return setting === "themeLight" ? "light" : setting === "themeDark" ? "dark" : null
}

export function themeOnScreen(current: Pick<AppearanceSnapshot, "themeLight" | "themeDark">, mode: ThemeMode): string {
  return mode === "light" ? current.themeLight : current.themeDark
}
