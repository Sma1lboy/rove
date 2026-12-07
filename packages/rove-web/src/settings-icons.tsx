import {
  IconAdjustmentsHorizontal,
  IconArrowsSplit,
  IconBell,
  IconCode,
  IconInfoCircle,
  IconKeyboard,
  IconMessage,
  IconMicrophone,
  IconPalette,
  IconTerminal2,
  IconWorld,
  type Icon as TablerIcon,
} from "@tabler/icons-react"
import type { SettingsSection } from "./settings-sections.ts"
import { SETTINGS_NAV_ICON } from "./ui/settings.ts"

const ICON: Readonly<Record<SettingsSection, TablerIcon>> = {
  general: IconAdjustmentsHorizontal,
  appearance: IconPalette,
  browser: IconWorld,
  notifications: IconBell,
  keys: IconKeyboard,
  engines: IconTerminal2,
  autoRouting: IconArrowsSplit,
  voice: IconMicrophone,
  about: IconInfoCircle,
  feedback: IconMessage,
  dev: IconCode,
}

export function SectionIcon({ id }: { id: SettingsSection }) {
  const Section = ICON[id]
  return <Section className={SETTINGS_NAV_ICON} aria-hidden="true" />
}
