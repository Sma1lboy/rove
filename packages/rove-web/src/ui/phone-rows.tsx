import { IconApps, IconClock, IconFilter2, IconPlug, IconPlus, IconTerminal2 } from "@tabler/icons-react"
import type { ComponentProps, MouseEvent, ReactNode } from "react"
import { Chevron } from "./chevron.tsx"
import { CountBadge, GlassButton } from "./nav-button.tsx"

export function ScriptMark() {
  return <IconTerminal2 className="block size-4.5 flex-none translate-y-px text-muted-foreground" aria-hidden="true" />
}

const ROW =
  "relative flex min-h-15 w-full items-center gap-3 rounded-sm px-3 py-2 text-left active:not-has-[[data-pr-chip]:active]:bg-accent focus-visible:bg-accent focus-visible:outline-none [&>svg]:translate-y-0"
const FLASH =
  "pointer-events-none absolute inset-0 rounded-[inherit] bg-accent animate-[fade-out_560ms_ease-in_forwards] motion-reduce:hidden"
const LINE2 = "flex min-w-0 items-center gap-1.5 font-mono text-[13px] leading-[1.3] text-muted-foreground empty:hidden"

export function PhoneStatusRow(
  props: Omit<ComponentProps<"button">, "className" | "type" | "title"> & {
    lead?: ReactNode
    mark: ReactNode
    title: ReactNode
    dim?: boolean
    flash?: number
    line2: ReactNode
    trail?: ReactNode
    status: ReactNode
  },
) {
  const { lead, mark, title, dim, flash, line2, trail, status, ...rest } = props
  return (
    <button type="button" className={`${ROW} hover:bg-accent data-menu-open:bg-accent`} data-phone-row {...rest}>
      {!!flash && <span key={flash} className={FLASH} aria-hidden="true" data-row-flash />}
      {lead}
      {mark}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={`row-title truncate font-sans text-title ${dim ? "text-muted-foreground" : "text-foreground"}`}
        >
          {title}
        </span>
        <span className={LINE2}>{line2}</span>
      </span>
      {trail}
      {status}
    </button>
  )
}

const HEAD_BUTTON =
  "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-none bg-transparent p-0 pl-1 text-left text-inherit [font:inherit] hover:text-foreground"
const HEAD_ACTION =
  "grid size-11 flex-none cursor-pointer place-items-center border-none bg-transparent text-muted-foreground hover:text-foreground active:text-foreground"

export function PhoneGroupHead(props: {
  label: string
  collapsed: boolean
  onOpen?: (() => void) | undefined
  foldLabel: string
  onToggle: () => void
  view?: { label: string; onClick: (e: MouseEvent<HTMLButtonElement>) => void }
  add?: { label: string; onClick: () => void }
}) {
  return (
    <>
      <button
        type="button"
        className={HEAD_BUTTON}
        onClick={props.onOpen ?? props.onToggle}
        aria-expanded={props.onOpen ? undefined : !props.collapsed}
        aria-label={props.onOpen ? undefined : props.foldLabel}
      >
        <span className="truncate tracking-[0.06em] uppercase">{props.label}</span>
        {!props.onOpen && props.collapsed && <Chevron right />}
      </button>
      {props.onOpen && (
        <button
          type="button"
          className={HEAD_ACTION}
          aria-expanded={!props.collapsed}
          aria-label={props.foldLabel}
          onClick={props.onToggle}
        >
          <Chevron right={props.collapsed} />
        </button>
      )}
      {(props.view || props.add) && (
        <span className="-mr-2 flex flex-none items-center gap-2">
          {props.view && (
            <button
              type="button"
              className={HEAD_ACTION}
              aria-label={props.view.label}
              aria-haspopup="menu"
              data-group-view
              onClick={props.view.onClick}
            >
              <IconFilter2 className="size-4" stroke={2} aria-hidden="true" />
            </button>
          )}
          {props.add && (
            <button
              type="button"
              className={HEAD_ACTION}
              aria-label={props.add.label}
              data-group-add
              onClick={props.add.onClick}
            >
              <IconPlus className="size-4" stroke={2} aria-hidden="true" />
            </button>
          )}
        </span>
      )}
    </>
  )
}

export function RoutinesButton(props: { label: string; count: number; onClick: () => void }) {
  return (
    <GlassButton size="nav" kind="routines" label={props.label} onClick={props.onClick}>
      <IconClock className="size-5.5" aria-hidden="true" />
      {props.count > 0 && <CountBadge count={props.count} />}
    </GlassButton>
  )
}

export function ConnectorsButton(props: { label: string; onClick: () => void }) {
  return (
    <GlassButton size="nav" kind="connectors" label={props.label} onClick={props.onClick}>
      <IconPlug className="size-5.5" aria-hidden="true" />
    </GlassButton>
  )
}

export function ExtensionsButton(props: { label: string; onClick: () => void }) {
  return (
    <GlassButton size="nav" kind="extensions" label={props.label} onClick={props.onClick}>
      <IconApps className="size-5.5" aria-hidden="true" />
    </GlassButton>
  )
}

export function ComputerSwitch(props: { name: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="ml-2.5 flex min-h-6 min-w-0 cursor-pointer touch:min-h-11 hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring items-center gap-1 border-none bg-transparent p-0 font-mono text-meta text-muted-foreground active:text-foreground"
      aria-label={props.label}
      data-computer-switch
      onClick={props.onClick}
    >
      <span className="truncate">{props.name}</span>
      <Chevron />
    </button>
  )
}
