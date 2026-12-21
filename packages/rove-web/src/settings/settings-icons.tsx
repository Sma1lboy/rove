import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { SETTINGS_NAV_ICON } from "../ui/pages/settings.ts"
import type { SettingsSection } from "./settings-sections.ts"

const ICON: Readonly<Record<SettingsSection, IconName>> = {
  general: "adjustments-horizontal",
  appearance: "palette",
  browser: "world",
  notifications: "bell",
  widgets: "apps",
  keys: "keyboard",
  engines: "terminal",
  autoRouting: "arrows-split",
  voice: "microphone",
  about: "info-circle",
  feedback: "message",
  dev: "code",
}

export function SectionIcon({ id }: { id: SettingsSection }) {
  return <Icon name={ICON[id]} size="md" narrow="lg" className={SETTINGS_NAV_ICON} />
}
