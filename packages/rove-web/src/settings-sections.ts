export const SECTION_GROUPS = [
  { id: "preferences", sections: ["general", "connectors", "appearance", "notifications", "keys"] },
  { id: "agents", sections: ["engines", "plugins", "voice", "autoRouting"] },
  { id: "more", sections: ["about", "feedback", "dev"] },
] as const

export type SettingsSection = (typeof SECTION_GROUPS)[number]["sections"][number]
export type SettingsGroup = (typeof SECTION_GROUPS)[number]["id"]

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
