import { chipTint } from "@sma1lboy/rove-ui/chip.tsx"
export const TERM_MODAL_GRID = "grid grid-cols-2 gap-3 narrow:grid-cols-1"
export const TERM_MODAL_CARD =
  "flex flex-col gap-2 rounded-overlay border-hairline border-border bg-secondary p-3 text-left"
export const TERM_MODAL_CARD_NEW =
  "flex flex-col gap-2 rounded-overlay border-hairline border-primary bg-secondary p-3 text-left"
export const TERM_MODAL_HEAD = "flex items-center justify-between gap-2"
export const TERM_MODAL_LABEL = "font-sans text-meta font-medium text-foreground"
export const TERM_MODAL_TAG =
  "rounded-full border-hairline border-border px-2 py-0.5 font-sans text-meta text-muted-foreground"
export const TERM_MODAL_TAG_NEW = `rounded-full px-2 py-0.5 font-sans text-meta ${chipTint("primary")}`
export const TERM_MODAL_SCREEN =
  "flex flex-col gap-1 rounded-xs border-hairline border-border bg-background px-2 py-2 font-sans text-meta leading-tight"
export const TERM_MODAL_LINE = "truncate text-foreground"
export const TERM_MODAL_LINE_DIM = "truncate text-subtle-foreground"
export const TERM_MODAL_PROMPT = "truncate text-primary"
export const TERM_MODAL_METER = "flex items-end gap-0.5 pt-1"
export const TERM_MODAL_BAR_HIGH = "h-3 flex-1 rounded-xs bg-destructive/65"
export const TERM_MODAL_BAR_MID = "h-2 flex-1 rounded-xs bg-destructive/40"
export const TERM_MODAL_BAR_LOW = "h-1 flex-1 rounded-xs bg-success/70"
export const TERM_MODAL_BAR_TINY = "h-0.5 flex-1 rounded-xs bg-success/45"
export const TERM_MODAL_FOOT = "text-meta text-muted-foreground"
