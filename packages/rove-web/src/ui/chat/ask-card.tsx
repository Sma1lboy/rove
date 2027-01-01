import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { type ComponentProps, type ReactNode, useLayoutEffect, useRef } from "react"
import { askLabel } from "./ask-label.ts"
import * as s from "./transcript.ts"

export interface AskTab {
  readonly id: string
  readonly label: string
  readonly done?: boolean
}

export function AskTabs({
  tabs,
  value,
  onChange,
}: {
  tabs: readonly AskTab[]
  value: string
  onChange: (id: string) => void
}) {
  const row = useRef<HTMLDivElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: another tab in front is the cue
  useLayoutEffect(() => {
    const list = row.current?.querySelector<HTMLElement>("[role=tablist]")
    const tab = list?.querySelector<HTMLElement>("[aria-selected=true]")
    if (!list || !tab) return
    const past = tab.offsetLeft + tab.offsetWidth - list.clientWidth
    list.scrollLeft = Math.min(tab.offsetLeft, Math.max(list.scrollLeft, past))
  }, [value])
  return (
    <div ref={row} className={s.LIVE_MENU_TABS}>
      <Tabs
        boxed
        className={s.LIVE_MENU_TAB_ROW}
        tabs={tabs.map(({ id, label, done }) => ({ id, label: done ? `✓ ${label}` : label }))}
        value={value}
        onChange={onChange}
      />
    </div>
  )
}

export function AskOption({
  at,
  label,
  detail,
  recommended,
  checked,
  picked = false,
  children,
  ...press
}: {
  at: number
  label: string
  detail?: string
  recommended?: boolean
  checked?: boolean
  picked?: boolean
  children?: ReactNode
} & Omit<ComponentProps<typeof Button>, "variant" | "className" | "children">) {
  const { text, best } = askLabel(label, recommended)
  return (
    <Button
      data-menu-option=""
      data-ask-option={best ? "best" : ""}
      variant="row"
      className={picked ? `${s.LIVE_MENU_OPTION} bg-primary-soft` : s.LIVE_MENU_OPTION}
      role={checked === undefined ? undefined : "checkbox"}
      aria-checked={checked}
      aria-label={label}
      aria-description={detail}
      aria-busy={picked || undefined}
      {...press}
    >
      <span className={s.LIVE_MENU_BADGE} aria-hidden="true">
        {String.fromCharCode(65 + at)}
      </span>
      <span className={s.LIVE_MENU_TEXT}>
        <span className={s.LIVE_MENU_LABEL}>
          {checked !== undefined && <span className={s.liveCheck(checked)} />}
          {best && <Mark is="star" className="flex-none text-primary" />}
          <span className={best ? "font-semibold" : undefined}>{text}</span>
        </span>
        {detail && <span className={s.LIVE_MENU_DETAIL}>{detail}</span>}
      </span>
      {checked === undefined && (
        <span className={s.LIVE_MENU_GO}>
          {picked ? <Mark is="check" className="text-success" /> : <Chevron right />}
        </span>
      )}
      {children}
    </Button>
  )
}
