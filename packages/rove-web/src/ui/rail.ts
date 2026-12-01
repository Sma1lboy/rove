import { RAIL_FRAME } from "./shell.ts"

/** Class recipes for the rail row's extras: the tree guides, the fold count, the PR chip and its card, the title tip. */

/** A child steps in under its parent. */
export const CHILD_INDENT = "-mr-0.5 ml-0 flex flex-none self-stretch"

// A guide column is not positioned, so its line spans the row's full height whatever the row's padding, and rows join.
const LINE =
  "before:absolute before:top-0 before:ml-1 before:content-[''] before:[border-left:var(--hairline)_solid_var(--line-active)]"
const GUIDE = {
  blank: "",
  pipe: `${LINE} before:bottom-0`,
  tee: `${LINE} before:bottom-0`,
  // A rounded hook into the last child.
  elbow: `${LINE} before:w-2 before:bottom-1/2 before:rounded-bl-[6px] before:[border-bottom:var(--hairline)_solid_var(--line-active)]`,
} as const
export const guideClass = (kind: keyof typeof GUIDE): string => `w-3 ${GUIDE[kind]}`

/** The whole chip column of the row is the target, not just the glyph; a clear button like the project header's chevron: no fill, only the glyph brightens. */
export const FOLD_TOGGLE =
  "-mx-1 inline-flex min-w-6 cursor-pointer items-center justify-center gap-1 self-stretch px-2 font-mono text-muted hover:text-ink"

/** An open parent's chevron shows on the row's hover, focus or touch, as the project header's open one. */
export const FOLD_OPEN = "opacity-0 group-hover/row:opacity-100 group-focus-visible/row:opacity-100 touch:opacity-100"

export const PR_CHIP = "inline-flex items-center gap-1"
export const PR_CHIP_COUNT = "font-sans"
/** A phone row's chip: a 44px target around the glyph (the margins give the padding back), its own press. */
export const PR_CHIP_HIT = "group -mx-2.5 -my-2 grid min-h-11 min-w-11 flex-none cursor-pointer place-items-center px-1"
export const PR_CHIP_FACE =
  "inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-1.5 py-0.5 font-mono text-[13px] leading-[1.3] group-hover:bg-hover group-active:bg-hover motion-safe:transition-transform motion-safe:duration-120 motion-safe:ease-out group-active:scale-97"
/** The sheet's PR list stops at about ten rows and scrolls. */
export const PR_SHEET_LIST = "max-h-[60dvh] overscroll-contain"
export const prListClass = (closing: boolean): string =>
  `fixed z-35 flex max-h-[min(380px,60vh)] w-85 max-w-[calc(100vw-24px)] animate-pr-list-in flex-col overflow-y-auto overscroll-contain rounded-md border-hairline border-line bg-surface p-1.5 shadow-popover transition-[opacity,translate] duration-120 ease-in motion-reduce:animate-none motion-reduce:transition-none ${closing ? "-translate-x-1 opacity-0" : ""}`
export const PR_LIST_ITEM =
  "flex flex-col gap-1 rounded-[calc(var(--radius)-6px)] px-3 py-2 text-left font-sans enabled:hover:bg-hover"
export const PR_LIST_TITLE = "truncate font-semibold text-ink"
export const PR_LIST_LINE = "flex items-baseline gap-0 text-meta leading-[inherit] whitespace-nowrap"
export const PR_LIST_STATE = "inline-flex items-baseline gap-1.25"
export const PR_LIST_GLYPH = "font-mono"
/** A flex item drops its leading space; `pre` keeps the `, ` after the state word. */
export const PR_LIST_META = "overflow-hidden text-ellipsis whitespace-pre text-muted"
export const PR_LIST_STATS = "ml-auto flex gap-1.5 pl-3 tabular-nums"

/** A task on another machine: a small cloud just before the row's state. */
export const CLOUD_MARK = "inline-flex flex-none items-center text-subtle"
/** Its icon, stroked like the rail's Settings icon. */
export const CLOUD_ICON =
  "size-3.5 flex-none fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]"

/** The rail itself; `rail` stays as the hook focus and pane code find it by. */
export const RAIL = `group/rail rail @container row-1 flex min-h-0 flex-col focus:outline-none ${RAIL_FRAME}`
/** One line, whatever the rail's width: the wordmark left, the inbox count and the update arrow right. */
export const RAIL_HEAD =
  "flex min-w-0 items-center gap-2.5 overflow-hidden px-3.5 pt-3.5 pb-2.5 whitespace-nowrap narrow:px-4"
export const RAIL_SEARCH = "flex gap-1 px-3.5 pb-2 text-meta"
export const RAIL_SEARCH_FIELD =
  "min-w-0 flex-1 border-none bg-transparent p-0 text-ink [font:inherit] outline-none placeholder:text-subtle"
/** The rail's note while no task exists; the workspace beside it carries the way forward. On the task rows' left edge. */
export const RAIL_EMPTY = "m-0 px-2 py-3 font-mono text-meta text-subtle"
/** The rail scrolls without a visible bar (the owner's call: the list reads cleaner without one). */
export const railBody = (sorting: boolean): string =>
  `flex-1 overflow-y-auto px-1.5 pt-1 pb-3 narrow:px-2 narrow:pb-24 scrollbar-none ${sorting ? "[&>[data-row]]:[transition:transform_150ms_ease-out,scale_150ms_ease-out,opacity_150ms_ease-out] motion-reduce:[&>[data-row]]:transition-none [&>[data-row]]:[box-shadow:none]! [&>[data-row]:not([data-lifted])]:opacity-45" : ""}`
/** Keyboard cursor: shown only while the rail has keyboard focus, as the TUI sidebar's; a mouse click draws none. */
export const RAIL_CURSOR =
  "group-[:is(:focus-visible,:has(:focus-visible))]/rail:[box-shadow:inset_0_0_0_1px_var(--focus)]"

/** A project section header, as Claude's sidebar: the chevron folds the group and + starts a task in it. Move mode washes it; a drag brightens and pops its name. */
export const projectHead = (o: { moving: boolean; dragging: boolean; grab: boolean }): string =>
  `group/head mx-2 mt-1.5 mb-1 flex items-center gap-1 font-mono text-meta font-semibold normal-nums not-first:mt-4.5 ${o.dragging ? "origin-left scale-[1.03] cursor-grabbing text-ink motion-reduce:scale-none" : "text-subtle"} ${o.grab && !o.dragging ? "cursor-grab [&>button:first-child]:cursor-grab" : ""} ${o.moving ? "bg-accent-soft after:font-mono after:text-meta after:font-medium after:normal-nums after:text-accent after:content-['move']" : ""}`
const HIT =
  "touch:relative touch:after:absolute touch:after:-inset-x-1.5 touch:after:-inset-y-3 touch:after:content-['']"
const PROJECT_BUTTON =
  "inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-xs border-none bg-transparent px-1 py-0.5 text-inherit [font:inherit] hover:text-ink touch:relative touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-3 touch:after:content-['']"
export const PROJECT_NAME = `-ml-1 ${PROJECT_BUTTON}`
export const PROJECT_TOGGLE = `group/toggle ${PROJECT_BUTTON}`
/** Always show a folded chevron; an open one appears on hover, focus or touch. */
export const projectChevron = (folded: boolean): string =>
  folded ? "" : "opacity-0 group-hover/head:opacity-100 group-focus-visible/toggle:opacity-100 touch:opacity-100"
/** The 20px + overhangs by 4.5px to centre on the task rows' 11px status dots. */
/** The header's right-hand buttons (view, +), pinned to its end. */
export const PROJECT_TOOLS = "-mr-[4.5px] ml-auto flex shrink-0 items-center narrow:-mr-0.5"
export const PROJECT_ADD = `flex size-5 shrink-0 items-center justify-center cursor-pointer rounded-xs border-none bg-transparent text-muted opacity-0 [font:400_var(--fs-display)/1_var(--sans)] group-hover/head:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 touch:opacity-100 ${HIT}`
