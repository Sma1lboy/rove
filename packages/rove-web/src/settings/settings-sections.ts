import { hasDesktopBrowser } from "../browser/desktop-browser.ts"
import { hasIosWidgets } from "../widgets/widget-feed.ts"

export const SECTION_GROUPS = [
  { id: "preferences", sections: ["general", "appearance", "browser", "notifications", "widgets", "keys"] },
  { id: "agents", sections: ["engines", "voice", "autoRouting"] },
  { id: "more", sections: ["about", "feedback", "dev"] },
] as const

export type SettingsSection = (typeof SECTION_GROUPS)[number]["sections"][number]
export type SettingsGroup = (typeof SECTION_GROUPS)[number]["id"]

export function visibleSectionGroups(
  desktopBrowserAvailable = hasDesktopBrowser(),
  iosWidgets = hasIosWidgets(),
): ReadonlyArray<{
  readonly id: SettingsGroup
  readonly sections: readonly SettingsSection[]
}> {
  return SECTION_GROUPS.map((group) => ({
    id: group.id,
    sections: group.sections.filter(
      (id) => (id !== "browser" || desktopBrowserAvailable) && (id !== "widgets" || iosWidgets),
    ),
  }))
}

export interface SettingsView {
  readonly section: SettingsSection
  readonly drilled: boolean
}

export const FIRST_SECTION: SettingsSection = "general"

export const initialView = (section?: SettingsSection): SettingsView => ({
  section: section ?? FIRST_SECTION,
  drilled: section !== undefined,
})

export function backFrom(view: SettingsView, narrow: boolean): "list" | "close" {
  return narrow && view.drilled ? "list" : "close"
}
