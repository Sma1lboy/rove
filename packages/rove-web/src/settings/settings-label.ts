import { t } from "../i18n/index.ts"
import { ts } from "./settings-copy.ts"
import type { SettingsSection } from "./settings-sections.ts"

const TUI_SECTION_NAME: Partial<Record<SettingsSection, string>> = {
  general: "sections.general",
  engines: "sections.engines",
  autoRouting: "sections.autoRouting",
  keys: "sections.keys",
  feedback: "sections.feedback",
  dev: "sections.dev",
}

export const sectionLabel = (id: SettingsSection): string => {
  const tui = TUI_SECTION_NAME[id]
  return tui ? ts(tui) : t(`settings.sections.${id}`)
}
