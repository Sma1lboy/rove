import { PANEL_GUTTER } from "./panel.ts"
import { PENDING_BLOCK } from "./transcript.ts"

export const CTX = `scrollbar-none flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto ${PANEL_GUTTER} py-3`
export const CTX_INLINE = "flex flex-col gap-1 px-1.5 pt-1 text-meta tabular-nums"
export const CTX_EMPTY = `m-0 ${PANEL_GUTTER} py-3 font-mono text-meta text-muted`
export const CTX_HEAD = "flex items-baseline justify-between gap-3 font-sans text-meta tabular-nums"
export const CTX_HEAD_USED = "text-display font-semibold text-ink"
export const CTX_BAR = "flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-inset"
export const ctxSegClass = (dim: boolean): string =>
  `h-full min-w-[2px] flex-none transition-[width,opacity] duration-300 ease-snap motion-reduce:transition-none ${dim ? "opacity-35" : ""}`
export const ctxStaleClass = (stale: boolean): string =>
  `transition-[opacity,filter] duration-200 ease-out motion-reduce:transition-none ${stale ? "opacity-50 blur-[1.5px]" : ""}`
export const CTX_PENDING_TEXT = `h-3 w-20 flex-none ${PENDING_BLOCK}`
export const CTX_PENDING_BAR = `${CTX_BAR} ${PENDING_BLOCK}`
export const CTX_ROWS = "m-0 flex list-none flex-col gap-0.5 p-0"
const CTX_ROW = "-mx-1.5 flex h-7 min-w-0 items-center gap-2 rounded-sm px-1.5 font-sans text-body tabular-nums"
export const CTX_GAP = "mt-2 border-t-hairline border-t-line pt-2"
export const ctxRowClass = (lit: boolean): string =>
  `${CTX_ROW} transition-colors duration-140 hover:bg-hover ${lit ? "bg-hover" : ""}`
export const CTX_SWATCH = "grid size-[9px] flex-none grid-cols-2 grid-rows-2 gap-px text-line [&>i]:bg-current"
export const CTX_NAME = "flex min-w-0 flex-1 items-center gap-1.5"
export const CTX_LABEL = "min-w-0 truncate text-ink"
export const CTX_VALUE = "w-[7ch] flex-none text-right text-meta text-ink"
export const CTX_PCT = "w-[6ch] flex-none text-right text-meta text-subtle"
export const CTX_NOTE = "m-0 font-mono text-meta text-subtle"
export const CTX_FOLD = "group/fold fold-ease"
export const CTX_SUMMARY =
  "cursor-pointer list-none group-open/fold:bg-hover focus-visible:bg-hover focus-visible:-outline-offset-1 focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus [&::-webkit-details-marker]:hidden"
export const CTX_CHEVRON =
  "inline-block flex-none text-subtle transition-transform duration-140 ease-snap group-open/fold:rotate-90"
export const CTX_ITEMS = "m-0 flex list-none flex-col p-0"
export const CTX_ITEM = `${CTX_ROW} h-6 pl-[23px] font-mono text-meta`
export const CTX_ITEM_NAME = "flex min-w-0 flex-1 overflow-hidden"
export const CTX_ITEM_DIR = "min-w-0 truncate text-subtle"
export const CTX_ITEM_LEAF = "flex-none text-muted"
export const CTX_ITEM_VALUE = "w-[7ch] flex-none text-right text-muted"
export const CTX_ITEM_PAD = "w-[6ch] flex-none"
