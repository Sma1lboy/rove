import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { MENU } from "@sma1lboy/rove-ui/popover-recipes.ts"
import type { ReactNode } from "react"
import { t } from "../i18n/index.ts"
import * as C from "../ui/chat/composer.ts"
import { LaterField } from "./new-session-later.tsx"
import { ChipPopover } from "./new-session-menus.tsx"

export function ComposerMore(props: {
  busy: boolean
  onLater?: (at: Date) => void
  onInvalid: (message: string) => void
}) {
  if (!props.onLater) return null
  return (
    <ChipPopover
      field="later"
      yields="trail"
      title={t("newSession.later")}
      disabled={props.busy}
      label={
        <>
          <Icon name="clock" narrow="lg" />
          <span className={C.CHIP_WORD}>{t("newSession.laterConfirm")}</span>
        </>
      }
    >
      {(close) => (
        <div className={`${MENU} motion-safe:animate-fade-in`}>
          <LaterField
            onBack={close}
            onInvalid={props.onInvalid}
            onSchedule={(at) => {
              close()
              props.onLater?.(at)
            }}
          />
        </div>
      )}
    </ChipPopover>
  )
}

export function AdvancedOptions(props: { open: boolean; onToggle: () => void; children: ReactNode }) {
  const { open, onToggle, children } = props
  return (
    <div data-align-controls className={C.OPTIONS}>
      <Button
        variant="row"
        className={`${C.chipClass()} ${C.ADVANCED}`}
        title={t("newSession.advanced")}
        aria-label={t("newSession.advanced")}
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="flex h-lh items-center gap-1 text-subtle">
          <Icon name="adjustments-horizontal" size="md" narrow="lg" />
          <Chevron className="narrow:hidden" right={!open} />
        </span>
      </Button>
      {open && <div className={C.OPTION_ITEMS}>{children}</div>}
    </div>
  )
}
