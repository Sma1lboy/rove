import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { EASE_COLORS } from "@sma1lboy/rove-ui/recipes.ts"
import type { ReactNode } from "react"

export const PANE = "group/pane flex min-h-0 min-w-0 flex-1 flex-col outline-none"
export const PANE_FADE = "pb-6 mask-b-from-[calc(100%-1.5rem)]"
export const PANE_REST = `scrollbar-none min-h-0 basis-0 overflow-y-auto transition-[flex-grow,opacity] duration-180 ease-snap motion-reduce:transition-none ${PANE_FADE}`
export const PANE_SCROLL = "scrollbar-none min-h-0 overflow-y-auto"
export const PANE_LEAD = "grid w-3.5 flex-none place-items-center text-subtle-foreground"
export const PANE_INSET = "pr-1.75 pl-7"
export const PANE_NOTE = "font-mono text-meta text-subtle-foreground tabular-nums"
export const PANE_HINT = `m-0 py-1 font-sans text-meta text-subtle-foreground ${PANE_INSET}`
export const PANE_LOG =
  "m-0 mr-1.75 mb-1 ml-7 max-h-40 overflow-y-auto rounded-sm border-hairline border-border bg-secondary px-2 py-1.5 font-mono text-meta whitespace-pre-wrap wrap-anywhere text-muted-foreground"
export const PANE_SEARCH =
  "[&>svg]:left-1.5! narrow:[&>svg]:left-1.25! [&>button]:right-px touch:[&>button]:-right-1.25 [&_input]:pl-[calc(--spacing(7)-var(--hairline))]!"

const SIZE = "min-h-7 touch:min-h-11"
const TOOLS =
  "flex flex-none items-center has-[>[data-words]:last-child]:pr-1.75 touch:-mr-1.5 touch:[&>button]:after:absolute touch:[&>button]:after:-inset-y-0.5 touch:[&>button]:after:right-0 touch:[&>button]:after:-left-1 touch:[&>button]:after:content-['']"

export function PaneTools({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <span className={`${TOOLS} ${className}`} data-align-right="pane-end">
      {children}
    </span>
  )
}

export function PaneHead(props: {
  readonly title: ReactNode
  readonly hint?: string
  readonly lead?: ReactNode
  readonly open?: boolean
  readonly onPress?: () => void
  readonly tools?: ReactNode
}) {
  const inside = (
    <>
      <span className={PANE_LEAD} data-align-left="panel">
        {props.open === undefined ? props.lead : <Chevron right={!props.open} />}
      </span>
      <span className="flex min-w-0 items-baseline gap-x-2 py-1" data-align-left="pane-text" data-align-one-line="">
        {props.title}
      </span>
    </>
  )
  const box = `@container flex min-w-0 flex-1 items-center gap-2 pr-1.75 pl-1.5 text-left ${SIZE}`
  return (
    <div className="flex items-center font-sans text-meta text-muted-foreground">
      {props.onPress ? (
        <Button
          variant="row"
          className={`${box} rounded-item hover:text-foreground ${EASE_COLORS}`}
          title={props.hint}
          aria-expanded={props.open}
          onClick={props.onPress}
        >
          {inside}
        </Button>
      ) : (
        <div className={box} title={props.hint}>
          {inside}
        </div>
      )}
      {props.tools && <PaneTools>{props.tools}</PaneTools>}
    </div>
  )
}

export function PaneSection(props: {
  readonly title: ReactNode
  readonly hint?: string
  readonly lead?: ReactNode
  readonly open?: boolean
  readonly onToggle?: () => void
  readonly onPress?: () => void
  readonly tools?: ReactNode
  readonly className?: string
  readonly children?: ReactNode
}) {
  const { open = true, onToggle, className = "", children, ...head } = props
  return (
    <div className={`flex flex-none flex-col pb-2 ${className}`}>
      <PaneHead {...head} open={onToggle ? open : undefined} onPress={onToggle ?? head.onPress} />
      {children && <Fold open={open}>{children}</Fold>}
    </div>
  )
}

export function PaneLine(props: {
  readonly lead?: ReactNode
  readonly text: ReactNode
  readonly hint?: string
  readonly note?: ReactNode
  readonly open?: boolean
  readonly onPress?: () => void
  readonly tools?: ReactNode
}) {
  const box =
    "flex min-h-6 min-w-0 flex-1 items-center gap-2 py-0.75 pr-1.75 pl-1.5 text-left font-mono text-meta text-foreground touch:min-h-11"
  const inside = (
    <>
      <span className={PANE_LEAD} data-align-left="panel">
        {props.lead}
      </span>
      <span className="flex min-w-[45%] flex-1 items-center gap-1.5" data-align-left="pane-text">
        <span className="min-w-0 truncate">{props.text}</span>
        {props.open !== undefined && <Chevron right={!props.open} className="text-subtle-foreground" />}
      </span>
      {props.note !== undefined && (
        <span className={`${PANE_NOTE} min-w-0 truncate`} data-align-right={props.tools ? undefined : "pane-end"}>
          {props.note}
        </span>
      )}
    </>
  )
  return (
    <div className={`flex items-center rounded-item ${EASE_COLORS} ${props.onPress ? "hover:bg-accent" : ""}`}>
      {props.onPress ? (
        <Button variant="row" className={box} title={props.hint} aria-expanded={props.open} onClick={props.onPress}>
          {inside}
        </Button>
      ) : (
        <div className={box} title={props.hint}>
          {inside}
        </div>
      )}
      {props.tools && <PaneTools className="-my-1">{props.tools}</PaneTools>}
    </div>
  )
}
