import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { navRowClass } from "@sma1lboy/rove-ui/nav-row.tsx"
import { memo } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { ShortcutBadge } from "../keys/prefix-guide.tsx"
import type { AppModel } from "../model.ts"
import { skillMissing } from "../mods/skill-status.ts"
import { ts } from "../settings/settings-copy.ts"
import { preloadSettings } from "../shell/open-actions.ts"
import { useStore } from "../store.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { RAIL_FOOT, RAIL_FOOT_ROW, RAIL_NAV_CUE } from "../ui/shell/page.ts"
import { UsageChips } from "../usage/usage-view.tsx"

export const RailFoot = memo(function RailFoot({
  model,
  narrow,
  onSettings,
  inbox,
}: { model: AppModel; narrow: boolean; onSettings: () => void; inbox: { count: number; onClick: () => void } }) {
  useLocale()
  const gap = useStore(skillMissing)
  const hint = ts("engines.skill.bannerHintWeb", { engines: gap.join(", ") })
  if (narrow) return null
  const defaultFoot = (
    <div className={RAIL_FOOT}>
      {!narrow && <UsageChips model={model} />}
      <div className={RAIL_FOOT_ROW}>
        <button
          type="button"
          className={`rail-nav-row ${navRowClass(false)}`}
          onMouseEnter={preloadSettings}
          onFocus={preloadSettings}
          onClick={onSettings}
        >
          <Icon name="settings" size="md" className="mr-2" />
          <span>{t("rail.settings")}</span>
          {gap.length > 0 && (
            <span className={RAIL_NAV_CUE} title={hint}>
              {t("rail.skillCue")}
            </span>
          )}
        </button>
        <ShortcutBadge model={model} bindingId="settings.open" />
      </div>
    </div>
  )
  return (
    <ThemeSlot
      slot="rail.footer"
      data={{
        unreadCount: inbox.count,
        settingsLabel: t("rail.settings"),
        usage: [],
        usageSummary: "",
        onOpenSettings: onSettings,
        onOpenInbox: inbox.onClick,
      }}
      fallback={defaultFoot}
    />
  )
})
