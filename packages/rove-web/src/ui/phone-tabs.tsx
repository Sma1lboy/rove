import { haptic } from "./haptic.ts"
import { Icon, type IconName } from "./icon.tsx"
import { EASE_COLORS } from "./motion.tsx"
import { CountBadge } from "./nav-button.tsx"
import { ICON_BUTTON_DOT } from "./panel.ts"

export interface PhoneTab {
  readonly id: string
  readonly label: string
  readonly icon: IconName
  readonly active: boolean
  readonly count?: number
  /** Something inside needs a look but has no number. */
  readonly dot?: boolean
  /** Drawn in the brand colour when not selected (the + in the middle). */
  readonly lead?: boolean
  readonly onClick: () => void
}

/** 55px, the terminal key row (49px) plus its 6px margin, so one takes the other's place without moving the composer. */
export const PHONE_TAB_STRIP = "flex h-13.75 flex-none items-center justify-around px-3"

/** The phone's bottom navigation. The soft keyboard covers it. */
export function PhoneTabBar({ label, tabs }: { label: string; tabs: readonly PhoneTab[] }) {
  return (
    <nav aria-label={label} className={`${PHONE_TAB_STRIP} keyboard:hidden`} data-phone-tabs>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-label={tab.label}
          title={tab.label}
          aria-current={tab.active ? "page" : undefined}
          className={`relative grid h-11 w-15 cursor-pointer place-items-center rounded-full ${EASE_COLORS} active:scale-92 motion-reduce:active:scale-none ${tab.active ? "bg-secondary text-foreground" : tab.lead ? "text-primary" : "text-muted-foreground"}`}
          data-tab={tab.id}
          onClick={() => {
            haptic()
            tab.onClick()
          }}
        >
          <Icon name={tab.icon} size="lg" />
          {tab.count ? <CountBadge count={tab.count} /> : tab.dot && <span className={ICON_BUTTON_DOT} />}
        </button>
      ))}
    </nav>
  )
}
