import { PENDING_BLOCK } from "@sma1lboy/rove-ui/stale.tsx"
import { PANEL_GUTTER } from "../shell/panel.ts"

export const CTX = `scrollbar-none flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto ${PANEL_GUTTER} py-3`
export const CTX_INLINE = "flex flex-col gap-1 px-1.5 pt-1 text-meta tabular-nums"
export const CTX_EMPTY = `m-0 ${PANEL_GUTTER} py-3 font-sans text-meta text-muted-foreground`
export const CTX_HEAD = "flex items-baseline justify-between gap-3 font-sans text-meta tabular-nums"
export const CTX_HEAD_USED = "text-display font-semibold text-foreground"
export const CTX_BAR = "flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-secondary"
export const ctxSegClass = (dim: boolean): string =>
  `h-full min-w-[2px] flex-none transition-[width,opacity] duration-300 ease-snap motion-reduce:transition-none ${dim ? "opacity-35" : ""}`
export const CTX_PENDING_TEXT = `h-3 w-20 flex-none ${PENDING_BLOCK}`
export const CTX_PENDING_BAR = `${CTX_BAR} ${PENDING_BLOCK}`
export const CTX_ROWS = "m-0 flex list-none flex-col gap-0.5 p-0"
const CTX_ROW = "-mx-1.5 flex h-7 min-w-0 items-center gap-2 rounded-item px-1.5 font-sans text-body tabular-nums"
export const CTX_GAP = "mt-2 border-t-hairline border-t-border pt-2"
export const ctxRowClass = (lit: boolean): string =>
  `${CTX_ROW} transition-colors duration-120 hover:bg-accent ${lit ? "bg-accent" : ""}`
export const CTX_SWATCH = "grid size-[9px] flex-none grid-cols-2 grid-rows-2 gap-px text-border [&>i]:bg-current"
export const CTX_NAME = "flex min-w-0 flex-1 items-center gap-1.5"
export const CTX_LABEL = "min-w-0 truncate text-foreground"
export const CTX_VALUE = "w-[7ch] flex-none text-right text-meta text-foreground"
export const CTX_PCT = "w-[6ch] flex-none text-right text-meta text-subtle-foreground"
export const CTX_NOTE = "m-0 font-sans text-meta text-subtle-foreground"
export const CTX_FOLD = "group/fold fold-ease"
export const CTX_SUMMARY =
  "cursor-pointer list-none group-open/fold:bg-accent focus-visible:bg-accent focus-visible:-outline-offset-1 focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
export const CTX_CHEVRON =
  "inline-block flex-none text-subtle-foreground transition-transform duration-120 ease-snap group-open/fold:rotate-90"
export const CTX_ITEMS = "m-0 flex list-none flex-col p-0"
export const CTX_ITEM = `${CTX_ROW} h-6 pl-[23px] font-mono text-meta`
export const CTX_ITEM_NAME = "flex min-w-0 flex-1 overflow-hidden"
export const CTX_ITEM_DIR = "min-w-0 truncate text-subtle-foreground"
export const CTX_ITEM_LEAF = "flex-none text-muted-foreground"
export const CTX_ITEM_VALUE = "w-[7ch] flex-none text-right text-muted-foreground"
export const CTX_ITEM_PAD = "w-[6ch] flex-none"
const CTX_POP_INSET = "px-3 w-narrow:px-5"
export const CTX_BRIEF = `flex min-h-0 w-96 max-w-full flex-col gap-3 overflow-y-auto ${CTX_POP_INSET} py-3 w-narrow:w-full w-narrow:pt-1 [&>*]:flex-none`
export const CTX_TOTAL = "m-0 flex min-h-6 items-center gap-2 font-sans text-body tabular-nums"
export const CTX_TOP = "m-0 pb-0.5 font-sans text-meta text-muted-foreground"
export const CTX_COST =
  "-mx-1.5 flex min-h-7 w-[calc(100%+12px)] min-w-0 items-center gap-2 rounded-item px-1.5 text-left font-sans text-body tabular-nums transition-colors duration-120 enabled:hover:bg-accent enabled:active:bg-accent touch:min-h-11 w-narrow:min-h-11 motion-reduce:transition-none"
export const CTX_COST_NAME = "flex min-w-0 flex-1 items-baseline gap-2"
export const CTX_COST_LEAF = "max-w-full flex-none truncate text-foreground"
export const CTX_COST_NOTE = "min-w-0 flex-1 truncate text-meta text-subtle-foreground"
export const CTX_COST_MARK = "grid w-3.5 flex-none place-items-center text-subtle-foreground"
export const CTX_MORE = `flex min-h-9 w-full flex-none items-center gap-2 border-t-hairline border-t-border ${CTX_POP_INSET} text-left font-sans text-body text-foreground transition-colors duration-120 hover:bg-accent active:bg-accent touch:min-h-11 w-narrow:min-h-11 motion-reduce:transition-none`
export const CTX_COST_REST = "pl-5 text-meta text-subtle-foreground"
