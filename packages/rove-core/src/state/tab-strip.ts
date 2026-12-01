export const TAB_STRIP_MODE_KEY = "chat.tabStrip.mode"

export type TabStripMode = "always" | "multipleOnly" | "never"

export const TAB_STRIP_MODES: readonly TabStripMode[] = ["always", "multipleOnly", "never"]

export const DEFAULT_TAB_STRIP_MODE: TabStripMode = "never"

export const TAB_STRIP_HIDE_SINGLE_KEY = "chat.tabStrip.hideSingle"

export function resolveTabStripMode(stored: unknown, legacyHideSingle: unknown): TabStripMode {
  if (typeof stored === "string" && (TAB_STRIP_MODES as readonly string[]).includes(stored)) {
    return stored as TabStripMode
  }
  if (legacyHideSingle === true) return "multipleOnly"
  if (legacyHideSingle === false) return "always"
  return DEFAULT_TAB_STRIP_MODE
}

export function tabStripVisible(mode: TabStripMode, tabCount: number): boolean {
  if (mode === "never") return false
  if (mode === "multipleOnly") return tabCount >= 2
  return true
}
