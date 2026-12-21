import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { MenuBackRow } from "@sma1lboy/rove-ui/option-list.tsx"
import { CLIP, MENU, rowClass } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { type ReactNode, useState } from "react"
import { t } from "../i18n/index.ts"
import * as C from "../ui/chat/composer.ts"
import { LaterField } from "./new-session-later.tsx"
import { type AgentPlace, AgentPlaceMenu } from "./new-session-machine.tsx"
import { ChipPopover } from "./new-session-menus.tsx"

export function ComposerMore(props: {
  busy: boolean
  onLater?: (at: Date) => void
  onInvalid: (message: string) => void
  agentPlace?: AgentPlace | undefined
}) {
  const [view, setView] = useState<"root" | "later" | "agent">("root")
  const place = props.agentPlace
  if (!place && !props.onLater) return null
  return (
    <ChipPopover
      field="more"
      yields="trail"
      title={t("newSession.more")}
      label={
        <span>
          <Mark is="more" />
        </span>
      }
      onClose={() => setView("root")}
    >
      {(close) => {
        if (view === "later") {
          return (
            <div className={`${MENU} motion-safe:animate-fade-in`}>
              <MenuBackRow label={t("newSession.later")} onClick={() => setView("root")} />
              <LaterField
                onBack={() => setView("root")}
                onInvalid={props.onInvalid}
                onSchedule={(at) => {
                  close()
                  props.onLater?.(at)
                }}
              />
            </div>
          )
        }
        if (view === "agent" && place) {
          return (
            <AgentPlaceMenu
              {...place}
              onBack={() => setView("root")}
              onPick={(there) => {
                place.onPick(there)
                close()
              }}
            />
          )
        }
        return (
          <div role="menu" className={MENU}>
            {place && (
              <Row
                label={t("newSession.agentPlace")}
                dim={place.there ? place.machine : t("newSession.thisMachine")}
                sub
                disabled={props.busy}
                onClick={() => setView("agent")}
              />
            )}
            {props.onLater && (
              <Row label={t("newSession.later")} sub disabled={props.busy} onClick={() => setView("later")} />
            )}
          </div>
        )
      }}
    </ChipPopover>
  )
}

function Row(props: { label: string; dim?: ReactNode; sub?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`${rowClass({ cursor: false })} enabled:hover:bg-hover`}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <span className={CLIP}>{props.label}</span>
      {(props.dim !== undefined || props.sub) && (
        <span className={`${C.SUBMENU_DIM} text-muted-foreground`}>
          {props.dim}
          {props.sub && <Chevron right />}
        </span>
      )}
    </button>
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
        <span className="flex h-lh items-center gap-1.5 text-subtle">
          <Icon name="adjustments-horizontal" size="md" narrow="lg" />
          <Chevron className="narrow:hidden" right={!open} />
        </span>
      </Button>
      {open && <div className={C.OPTION_ITEMS}>{children}</div>}
    </div>
  )
}
