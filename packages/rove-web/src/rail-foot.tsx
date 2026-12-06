import { IconSettings } from "@tabler/icons-react"
import { memo } from "react"
import { t, useLocale } from "./i18n/index.ts"
import { preloadSettings } from "./lazy-views.tsx"
import type { AppModel } from "./model.ts"
import { newTaskMode } from "./new-session-draft.ts"
import { ShortcutBadge } from "./prefix-guide.tsx"
import { ts } from "./settings-copy.ts"
import { skillMissing } from "./skill-status.ts"
import { useStore } from "./store.ts"
import { ThemeSlot } from "./theme-package/declarative.tsx"
import { startNewTask } from "./ui.ts"
import { BarCapsule } from "./ui/nav-button.tsx"
import { RAIL_BAR_ICON, RAIL_FOOT, RAIL_FOOT_ROW, RAIL_NAV_CUE, RAIL_NAV_ICON, railNavRowClass } from "./ui/page.ts"
import { ICON_BUTTON_DOT } from "./ui/panel.ts"
import { usePhoneBar } from "./ui/phone.tsx"
import { UsageChips } from "./usage-view.tsx"
import { CallButton } from "./voice/call-panel.tsx"

export const RailFoot = memo(function RailFoot({
  model,
  narrow,
  onSettings,
  inbox,
}: { model: AppModel; narrow: boolean; onSettings: () => void; inbox: { count: number; onClick: () => void } }) {
  useLocale()
  const gap = useStore(skillMissing)
  const hint = ts("engines.skill.bannerHintWeb", { engines: gap.join(", ") })
  usePhoneBar(
    "list",
    narrow
      ? {
          wide: {
            label: t("rail.newTask"),
            note: t(`rail.newTaskMode.${newTaskMode()}`),
            onClick: () => startNewTask(),
          },
          capsule: (
            <BarCapsule
              settings={{
                label: gap.length > 0 ? `${t("rail.settings")}, ${hint}` : t("rail.settings"),
                onClick: onSettings,
                glyph: (
                  <>
                    <IconSettings className={RAIL_BAR_ICON} aria-hidden="true" />
                    {gap.length > 0 && <span className={ICON_BUTTON_DOT} />}
                  </>
                ),
              }}
              inbox={{ label: t("rail.inbox", { count: inbox.count }), onClick: inbox.onClick, count: inbox.count }}
            />
          ),
        }
      : null,
  )
  if (narrow) return null
  const defaultFoot = (
    <div className={RAIL_FOOT}>
      {!narrow && <UsageChips client={model.client} />}
      <CallButton model={model} />
      <div className={RAIL_FOOT_ROW}>
        <button
          type="button"
          className={`rail-nav-row ${railNavRowClass(false)}`}
          onMouseEnter={preloadSettings}
          onFocus={preloadSettings}
          onClick={onSettings}
        >
          <IconSettings className={RAIL_NAV_ICON} aria-hidden="true" />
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
