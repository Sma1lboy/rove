import { autoUpdate } from "@floating-ui/dom"
import { IconAdjustmentsHorizontal } from "@tabler/icons-react"
import { type ReactNode, useState } from "react"
import { t } from "./i18n/index.ts"
import { LaterField } from "./new-session-later.tsx"
import { type AgentPlace, AgentPlaceMenu } from "./new-session-machine.tsx"
import { ChipPopover } from "./new-session-menus.tsx"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import * as C from "./ui/composer.ts"
import { Mark } from "./ui/glyph.tsx"
import { MenuBackRow } from "./ui/menu-back.tsx"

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
            <div className={`${C.MENU} motion-safe:animate-fade-in`}>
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
          <div role="menu" className={C.MENU}>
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
      className={`${C.rowClass({ cursor: false })} enabled:hover:bg-hover`}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <span className={C.CLIP}>{props.label}</span>
      {(props.dim !== undefined || props.sub) && (
        <span className={`${C.SUBMENU_DIM} text-muted`}>
          {props.dim}
          {props.sub && <Chevron right />}
        </span>
      )}
    </button>
  )
}

export function keepOptionsVisible(panel: HTMLDivElement | null) {
  const form = panel?.closest("form")
  const viewport = form?.parentElement
  if (!panel || !form || !viewport) return
  return autoUpdate(form, panel, () => {
    const top = form.getBoundingClientRect().top + panel.offsetTop
    const shift = Math.max(0, viewport.getBoundingClientRect().top - top)
    panel.style.translate = shift ? `0 ${shift}px` : ""
  })
}

export function AdvancedToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Button
      variant="row"
      className={C.chipClass(open)}
      title={t("newSession.advanced")}
      aria-expanded={open}
      onClick={onToggle}
    >
      <IconAdjustmentsHorizontal aria-hidden="true" className="hidden size-4 narrow:block" />
      <span className={C.CHIP_WORD}>{t("newSession.advanced")}</span>
      <Chevron right={!open} className="narrow:hidden" />
    </Button>
  )
}
