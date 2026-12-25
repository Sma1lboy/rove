import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import type { ModRow } from "../settings/settings-mods.tsx"
import { openSettings } from "../shell/lazy-views.tsx"
import { dialog } from "../ui.ts"
import { hasIosWidgets } from "../widgets/widget-feed.ts"
import { WidgetsDialog } from "../widgets/widgets-section.tsx"

export function modMeta(p: ModRow): string {
  return [
    p.version ? `v${p.version}` : null,
    p.linked ? t("settings.mods.linked") : null,
    p.platformOk === false ? t("settings.mods.unsupportedPlatform") : null,
  ]
    .filter(Boolean)
    .join(" · ")
}

export const widgetCount = (p: ModRow): number => (p.enabled && p.declares?.widgets) || 0

export function openWidgets(model: AppModel, p: ModRow): void {
  if (hasIosWidgets()) openSettings(model, "widgets")
  else dialog.set(<WidgetsDialog client={model.client} modId={p.id} />)
}

export const about = (p: ModRow): string => (p.declares === null ? t("mods.manage.unreadable") : (p.description ?? ""))
