import { CAP_CENTRED } from "@sma1lboy/rove-ui/button.tsx"
import { railFrame } from "../shell/shell.ts"

export const CHILD_INDENT = "-mr-0.5 narrow:mr-0 ml-0 flex flex-none self-stretch"

const LINE =
  "before:absolute before:top-0 before:ml-1 before:content-[''] before:[border-left:var(--hairline)_solid_var(--line-active)]"
const GUIDE = {
  blank: "",
  pipe: `${LINE} before:bottom-0`,
  tee: `${LINE} before:bottom-0`,
  elbow: `${LINE} before:w-2 before:bottom-1/2 before:rounded-bl-sm before:[border-bottom:var(--hairline)_solid_var(--line-active)]`,
} as const
export const guideClass = (kind: keyof typeof GUIDE): string => `w-3 ${GUIDE[kind]}`

export const FOLD_TOGGLE =
  "-mx-1 inline-flex min-w-6 cursor-pointer items-center justify-center gap-1 self-stretch px-2 font-mono text-muted-foreground hover:text-foreground"

export const FOLD_OPEN = "opacity-0 group-hover/row:opacity-100 group-focus-visible/row:opacity-100 touch:opacity-100"

export const PR_CHIP = "inline-flex items-center gap-1"
export const PR_CHIP_COUNT = `min-w-[1ch] translate-y-px font-sans tabular-nums ${CAP_CENTRED}`
export const PR_CHIP_HIT = "group -mx-2.5 -my-2 grid min-h-11 min-w-11 flex-none cursor-pointer place-items-center px-1"
export const PR_CHIP_FACE =
  "inline-flex items-center gap-1 whitespace-nowrap rounded-control px-2 py-0.5 font-mono text-body leading-[1.3] group-hover:bg-accent group-active:bg-accent motion-safe:transition-transform motion-safe:duration-120 motion-safe:ease-out group-active:scale-97"
export const PR_SHEET_LIST = "max-h-[60dvh] overscroll-contain"
export const prListClass = (closing: boolean): string =>
  `fixed z-35 flex max-h-[min(380px,60vh)] w-85 max-w-[calc(100vw-24px)] animate-pr-list-in flex-col overflow-y-auto overscroll-contain rounded-overlay border-hairline border-border/60 bg-popover p-1.5 shadow-popover transition-[opacity,translate] duration-120 ease-in motion-reduce:animate-none motion-reduce:transition-none ${closing ? "-translate-x-1 opacity-0" : ""}`
export const PR_LIST_ITEM = "flex flex-col gap-1 rounded-item px-3 py-2 text-left font-sans enabled:hover:bg-accent"
export const PR_LIST_TITLE = "truncate font-semibold text-foreground"
export const PR_LIST_LINE = "flex items-baseline gap-0 text-meta leading-[inherit] whitespace-nowrap"
export const PR_LIST_STATE = "inline-flex items-baseline gap-1.25"
export const PR_LIST_GLYPH = "font-mono text-[0.92em]"
export const PR_CHIP_GLYPH = "grid translate-y-px font-mono text-[0.92em]"
export const PR_LIST_META = "overflow-hidden text-ellipsis whitespace-pre text-muted-foreground"
export const PR_LIST_STATS = "ml-auto flex gap-1.5 pl-3 tabular-nums"

export const CLOUD_MARK = "inline-flex flex-none items-center text-subtle-foreground"

export const railClass = (flushTop = false): string =>
  `group/rail rail @container row-1 flex min-h-0 flex-col focus:outline-none narrow:-mb-(--tabs-h,0px) ${railFrame(flushTop)}`
export const RAIL = railClass(false)
export const RAIL_HEAD =
  "flex min-w-0 items-center gap-2.5 overflow-hidden px-3.5 pt-3.5 pb-2.5 whitespace-nowrap wide:pt-1 narrow:gap-1.5 narrow:px-4"
export const RAIL_SEARCH = "flex gap-1 px-3.5 pb-2 text-meta"
export const RAIL_SEARCH_FIELD =
  "min-w-0 flex-1 border-none bg-transparent p-0 text-foreground [font:inherit] outline-none placeholder:text-subtle-foreground"
export const RAIL_EMPTY = "m-0 px-2 py-3 font-sans text-meta text-subtle-foreground"
export const RAIL_BODY_WRAP = "relative flex min-h-0 flex-1 flex-col"
export const railPickBar = (open: boolean): string =>
  `absolute inset-x-1.5 bottom-2 rounded-overlay narrow:bottom-[calc(--spacing(2)+var(--tabs-h,0px))] border-hairline border-border/60 bg-popover p-1.5 shadow-popover transition-[opacity,translate] motion-reduce:transition-none narrow:inset-x-2 ${open ? "duration-160 ease-snap" : "pointer-events-none translate-y-2 opacity-0 duration-120 ease-in"}`
export const railBody = (sorting: boolean): string =>
  `flex-1 overflow-y-auto px-1.5 pt-1 pb-14 narrow:px-0 narrow:pb-[calc(--spacing(16)+var(--tabs-h,0px))] scrollbar-none ${sorting ? "[&_[data-row]]:[transition:transform_150ms_ease-out,scale_150ms_ease-out,opacity_150ms_ease-out] motion-reduce:[&_[data-row]]:transition-none [&_[data-row]]:[box-shadow:none]! [&_[data-row]:not([data-lifted])]:opacity-45 [&_[data-row]:hover:not([data-lifted],.bg-selected,.bg-primary-soft)]:bg-transparent [&_*]:cursor-grabbing!" : ""}`
export const RAIL_CURSOR =
  "group-[:is(:focus-visible,:has(:focus-visible))]/rail:[box-shadow:inset_0_0_0_1px_var(--focus)]"

export const projectHead = (o: { moving: boolean; dragging: boolean; grab: boolean; section?: boolean }): string =>
  `group/head mx-2 narrow:mx-4 mb-1 flex items-center gap-1 font-sans text-meta normal-nums ${o.section ? "mt-2 pl-2 font-medium" : "mt-1.5 font-semibold not-first:mt-4.5"} ${o.dragging ? "origin-left scale-[1.03] cursor-grabbing text-foreground motion-reduce:scale-none" : "text-subtle-foreground"} ${o.grab && !o.dragging ? "cursor-grab [&>button:first-child]:cursor-grab" : ""} ${o.moving ? "bg-[color-mix(in_oklab,var(--primary)_12%,var(--panel))] after:font-mono after:text-meta after:font-medium after:normal-nums after:text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] after:content-['move']" : ""}`
const PROJECT_BUTTON =
  "inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-control border-none bg-transparent px-1 py-0.5 text-inherit [font:inherit] hover:text-foreground touch:min-h-11"
export const PROJECT_NAME = `-ml-1 ${PROJECT_BUTTON}`
export const PROJECT_TOGGLE = `group/toggle touch:min-w-11 ${PROJECT_BUTTON}`
export const projectChevron = (folded: boolean): string =>
  folded ? "" : "opacity-0 group-hover/head:opacity-100 group-focus-visible/toggle:opacity-100 touch:opacity-100"
export const PROJECT_TOOLS = "-mr-[4.5px] ml-auto flex shrink-0 items-center narrow:-mr-0.5"
const HEAD_ACTION =
  "flex size-5 shrink-0 items-center justify-center cursor-pointer rounded-control border-none bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground touch:size-11"
export const PROJECT_ADD = `${HEAD_ACTION} opacity-0 group-hover/head:opacity-100 focus-visible:opacity-100 touch:opacity-100`
