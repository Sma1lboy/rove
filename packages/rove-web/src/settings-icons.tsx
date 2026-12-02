import {
  IconAdjustmentsHorizontal,
  IconApps,
  IconArrowsSplit,
  IconBell,
  IconClipboardText,
  IconCode,
  IconInfoCircle,
  IconKeyboard,
  IconMessage,
  IconMicrophone,
  IconPalette,
  IconPlugConnected,
  IconTerminal2,
  type Icon as TablerIcon,
} from "@tabler/icons-react"
import type { SettingsSection } from "./settings-sections.ts"
import { SETTINGS_NAV_ICON } from "./ui/settings.ts"

const ICON: Readonly<Record<SettingsSection, TablerIcon>> = {
  general: IconAdjustmentsHorizontal,
  appearance: IconPalette,
  notifications: IconBell,
  snippets: IconClipboardText,
  keys: IconKeyboard,
  engines: IconTerminal2,
  autoRouting: IconArrowsSplit,
  voice: IconMicrophone,
  connectors: IconPlugConnected,
  plugins: IconApps,
  about: IconInfoCircle,
  feedback: IconMessage,
  dev: IconCode,
}

export function SectionIcon({ id }: { id: SettingsSection }) {
  const Section = ICON[id]
  return <Section className={SETTINGS_NAV_ICON} aria-hidden="true" />
}
