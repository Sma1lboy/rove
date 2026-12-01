import { SQUARE } from "./glass.ts"
import { GROW as GROWS } from "./grow.ts"

export const NEW_SESSION =
  "flex min-h-0 min-w-0 flex-1 flex-col p-4 font-mono text-meta leading-[1.5] font-normal not-italic normal-nums"
export const HERO =
  "flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 overflow-hidden text-center keyboard:hidden"

export const COMPOSER = "relative mx-auto flex w-full max-w-[104ch] flex-none flex-col gap-2 keyboard:mt-auto"
export const NOTE = "pointer-events-none absolute bottom-full left-0 mb-2 flex flex-col gap-1"
export const CARD =
  "relative flex flex-col gap-2 rounded-md border-hairline border-line bg-surface px-3 py-2.5 focus-within:border-line-active"
export const CARD_ACTIONS = "flex flex-wrap items-center justify-end gap-1.5"
export const PROMPT = `${GROWS} min-h-[4.5em] w-full bg-transparent text-ink [border:0] [outline:0]`
export const BAR = "group/bar flex items-center gap-1.5 narrow:order-first"
export const TIGHT_WORD = "group-data-tight/bar:sr-only"
export const TIGHT_MARK = "hidden group-data-tight/bar:contents"
export const BAR_GROUP = "flex min-w-0 items-center gap-1.5 narrow:flex-1"
export const BAR_GROUP_END = "group/end ml-auto flex min-w-0 flex-none items-center gap-1.5"
export const GROW = "flex-1"
export const cardIcon = (on = false): string =>
  `flex h-7 min-w-7 cursor-pointer items-center justify-center rounded-sm px-1 narrow:first:-ml-1.25 has-[:disabled]:opacity-60 disabled:opacity-60 hover:bg-hover hover:text-ink ${on ? "text-accent" : "text-muted"}`
export const ICON =
  "size-3.25 flex-none fill-none stroke-current [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.3]"

export const CHIP_WORD = "narrow:sr-only"

const CHIP_FLOOR = "min-w-8.5"

const CHIP_PRESS =
  "transition-[scale,background-color,color] duration-150 ease-snap active:scale-97 active:bg-hover active:text-ink motion-reduce:transition-none motion-reduce:active:scale-none"

export const chipClass = (on = false): string =>
  `inline-flex max-w-[28ch] ${CHIP_FLOOR} items-center gap-1.5 overflow-hidden rounded-sm narrow:${SQUARE} ${CHIP_PRESS} border-hairline px-2.5 py-0.75 text-ellipsis whitespace-nowrap touch:py-1.75 narrow:min-h-11 narrow:text-[15px] hover:bg-hover hover:text-ink aria-expanded:bg-hover aria-expanded:text-ink ${
    on
      ? "border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-accent-soft text-accent"
      : "border-line text-muted"
  }`
export const TOGGLE_DISABLED = "disabled:cursor-default disabled:opacity-60"
export const dictateChip = (recording: boolean): string =>
  `${chipClass(recording)} min-w-[9ch] justify-center ${TOGGLE_DISABLED}`
export const DICTATE_PRESS = "touch-none select-none [-webkit-touch-callout:none]"

export const chipWrap = (yields = false): string =>
  `group/chip relative inline-flex ${CHIP_FLOOR} narrow:shrink-0 ${yields ? "group-data-tight/bar:shrink" : ""}`
export const POP =
  "absolute bottom-[calc(100%+6px)] left-0 z-20 flex max-h-[min(50vh,420px)] max-w-[min(52ch,calc(100vw-16px))] min-w-[min(34ch,calc(100vw-16px))] flex-col overflow-hidden rounded-md border-hairline border-line-active bg-surface shadow-popover group-[&]/end:group-last-of-type/chip:right-0 group-[&]/end:group-last-of-type/chip:left-auto"

export const MENU = "flex min-h-0 flex-col gap-1 overflow-x-hidden overflow-y-auto p-1.5 [outline:0]"
export const WIDE_MENU = `${MENU} w-[52ch] max-w-full`
export const ROWS = "flex min-h-0 flex-col overflow-x-hidden overflow-y-auto"
export const RULE = "mx-2 my-1 flex-none border-t border-t-line"
export const MENU_INPUT =
  "w-full rounded-none border-0 [border-bottom:var(--hairline)_solid_var(--line-faint)] bg-transparent px-1.5 py-2 font-mono text-meta font-normal normal-nums text-ink focus-visible:outline-none"
export const HEADING = "sticky top-0 z-1 m-0 bg-surface px-1.5 pt-1.5 pb-0.5 text-left"

export const rowClass = (o: { readonly cursor: boolean; readonly dim?: boolean }): string =>
  `flex w-full items-baseline gap-2 rounded-[calc(var(--radius)-6px)] px-2 py-1 text-left touch:py-2.5 disabled:cursor-default disabled:opacity-50 ${
    o.dim ? "text-subtle" : "text-ink"
  } ${o.cursor ? "bg-hover" : ""}`
export const CHECK = "flex-[0_0_1.5ch] text-accent"
export const DIM = "ml-auto pl-3"
export const SUBMENU_DIM = `${DIM} inline-flex items-center gap-1`
export const CLIP = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
export const CHIP_TEXT = `${CLIP} narrow:max-w-[13ch]`
export const CLIP_HEAD = `${CLIP} [direction:rtl]`
export const NAME = "flex-none whitespace-nowrap"
export const EMPTY_NOTE = "mx-2 my-1"
export const GROUP = "mx-2 mt-2 mb-0.5"
export const HINT = "m-0 flex-none border-t-hairline border-t-line px-2 pt-1.5 pb-0.5"

export const FIELD = "flex flex-col gap-0.5 px-1.5 py-0.5"
export const BRANCHES = "min-w-[36ch]"
export const LATER = "flex flex-wrap items-center justify-end gap-1.5 p-1.5"
