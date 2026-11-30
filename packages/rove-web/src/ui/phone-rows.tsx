/**
 * The phone's list rows, after the old iPhone app's task list: a mark, two lines, and the status dots. A session row
 * leads with its engine's mark; a routine row ends with its last run's dots.
 */

import type { ComponentProps, ReactNode } from "react"
import { Chevron } from "./chevron.tsx"
import { CountBadge, GlassButton } from "./nav-button.tsx"

/** In the engine mark's cell, for a routine that runs a command and no engine: a terminal prompt. */
export function ScriptMark() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="block size-4.5 flex-none translate-y-px fill-none stroke-current text-muted [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.3]"
      aria-hidden="true"
    >
      <path d="M3 3.5h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM4.5 6.5 6.5 8l-2 1.5M8 10h3" />
    </svg>
  )
}

/** The mark drops its 1px optical nudge here: on the row's centre with the title and the dots. */
const ROW =
  "relative flex min-h-15 w-full items-center gap-3 rounded-sm px-3 py-2 text-left active:not-has-[[data-pr-chip]:active]:bg-hover focus-visible:bg-hover focus-visible:outline-none [&>svg]:translate-y-0"
/** Replays on each return (the key) and each time the hidden list shows again. */
const FLASH =
  "pointer-events-none absolute inset-0 rounded-[inherit] bg-hover animate-[fade-out_560ms_ease-in_forwards] motion-reduce:hidden"
/** Hidden while empty, so a one-line row's title sits on the row's centre. */
const LINE2 = "flex min-w-0 items-center gap-1.5 font-mono text-[13px] leading-[1.3] text-muted empty:hidden"

/**
 * One row: `mark`, then the title over a muted mono line, then `trail` and `status` at the right edge, all on the
 * row's centre.
 * The whole row is one target; a long press opens its menu (`onContextMenu`).
 */
export function PhoneStatusRow(
  props: Omit<ComponentProps<"button">, "className" | "type" | "title"> & {
    /** What comes before the mark: a child row's indent. */
    lead?: ReactNode
    mark: ReactNode
    title: ReactNode
    /** Greyed: a paused routine, a row whose machine is away. */
    dim?: boolean
    /** The session the list came back from: its row washes once and fades, then looks like the rest. */
    flash?: number
    line2: ReactNode
    /** Before `status`, on the row's centre: a target of its own (the PR chip). */
    trail?: ReactNode
    status: ReactNode
  },
) {
  const { lead, mark, title, dim, flash, line2, trail, status, ...rest } = props
  return (
    <button type="button" className={`${ROW} hover:bg-hover data-menu-open:bg-hover`} data-phone-row {...rest}>
      {!!flash && <span key={flash} className={FLASH} aria-hidden="true" data-row-flash />}
      {lead}
      {mark}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`row-title truncate font-sans text-title ${dim ? "text-muted" : "text-ink"}`}>{title}</span>
        <span className={LINE2}>{line2}</span>
      </span>
      {trail}
      {status}
    </button>
  )
}

const HEAD_BUTTON =
  "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-none bg-transparent p-0 text-left text-inherit [font:inherit] hover:text-ink"

/** A group's header: its name in capitals (a tap folds it), then a + for a new session in it; a long press opens its actions. */
export function PhoneGroupHead(props: {
  label: string
  collapsed: boolean
  foldLabel: string
  onToggle: () => void
  /** The +: a new session in this group. Absent on a group that cannot start one. */
  add?: { label: string; onClick: () => void }
}) {
  return (
    <>
      <button
        type="button"
        className={HEAD_BUTTON}
        aria-expanded={!props.collapsed}
        aria-label={props.foldLabel}
        onClick={props.onToggle}
      >
        <span className="truncate tracking-[0.06em] uppercase">{props.label}</span>
        {props.collapsed && <Chevron right />}
      </button>
      {props.add && (
        <button
          type="button"
          className="-mr-2 grid size-11 flex-none cursor-pointer place-items-center border-none bg-transparent font-sans text-display text-muted hover:text-ink active:text-ink"
          aria-label={props.add.label}
          data-group-add
          onClick={props.add.onClick}
        >
          +
        </button>
      )}
    </>
  )
}

/** Lucide `blocks` (ISC). */
const BLOCKS = "M10 22V7a1 1 0 0 0-1-1H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5a1 1 0 0 0-1-1H2"

/** Beside the wordmark, left of Extensions: Lucide `clock` (ISC), with a count while routines need you. */
export function RoutinesButton(props: { label: string; count: number; onClick: () => void }) {
  return (
    <GlassButton size="nav" kind="routines" label={props.label} onClick={props.onClick}>
      <svg
        viewBox="0 0 24 24"
        className="size-5.5 fill-none stroke-current [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.6]"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M12 6v6l4 2" />
      </svg>
      {props.count > 0 && <CountBadge count={props.count} />}
    </GlassButton>
  )
}

/** Beside the wordmark, at the right edge: opens the sheet of pages extensions add. */
export function ExtensionsButton(props: { label: string; onClick: () => void }) {
  return (
    <GlassButton size="nav" kind="extensions" label={props.label} onClick={props.onClick}>
      <svg
        viewBox="0 0 24 24"
        className="size-5.5 fill-none stroke-current [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.6]"
        aria-hidden="true"
      >
        <path d={BLOCKS} />
        <rect x="14" y="2" width="8" height="8" rx="1" />
      </svg>
    </GlassButton>
  )
}

/** Beside the wordmark in the iPhone app: the computer on screen, a tap opens the app's list to switch or pair another. */
export function ComputerSwitch(props: { name: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="ml-2.5 flex min-h-11 min-w-0 cursor-pointer items-center gap-1 border-none bg-transparent p-0 font-mono text-meta text-muted active:text-ink"
      aria-label={props.label}
      data-computer-switch
      onClick={props.onClick}
    >
      <span className="truncate">{props.name}</span>
      <Chevron />
    </button>
  )
}
