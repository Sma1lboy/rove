import type { ModTone } from "@sma1lboy/rove-core/lib/pure/mods-core.ts"

const MOD_TONE: Readonly<Record<ModTone, string>> = {
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  error: "text-destructive",
  muted: "text-muted-foreground",
}

export const MODS_PAGE = "flex flex-col gap-3"
export const MODS_EMPTY = "[&_p]:mx-0 [&_p]:my-1"
export const MOD_PANE = "flex min-w-0 flex-col gap-2 font-sans text-body"
export const MOD_PANE_TITLE = "text-meta font-medium text-muted-foreground"
export const modBoxClass = (row: boolean, framed: boolean): string =>
  `flex min-w-0 items-start ${row ? "[&>form]:flex-[1_1_12em] [&>form]:self-center" : ""} ${framed ? "rounded-sm border-hairline border-border" : ""}`
export const modPageBoxClass = (o: { row: boolean; framed: boolean; grow: boolean; tint: boolean }): string =>
  `flex min-w-0 ${o.row ? "flex-wrap items-baseline [&>form]:flex-[1_1_12em] [&>form]:self-center" : "items-stretch [&>button]:self-start"} ${o.framed ? "rounded-md border-hairline border-border bg-card" : o.tint ? "rounded-md bg-secondary/50" : ""} ${o.grow ? "flex-1 basis-0" : ""}`
export const modPageTextClass = (o: { tone?: ModTone; bold: boolean; small: boolean; chip: boolean }): string =>
  `wrap-anywhere ${o.tone ? MOD_TONE[o.tone] : "text-foreground"} ${o.bold ? "font-semibold" : ""} ${o.chip ? "flex-none self-start rounded-xs bg-secondary px-1.5 py-px text-meta whitespace-nowrap" : `whitespace-pre-wrap ${o.small ? "text-meta" : ""}`}`
export const MOD_BUTTON_CURSOR = "outline-1 outline-offset-1 outline-ring"
export const modTextClass = (tone: ModTone | undefined, bold: boolean): string =>
  `whitespace-pre-wrap wrap-anywhere ${tone ? MOD_TONE[tone] : "text-foreground"} ${bold ? "font-semibold" : ""}`
export const MOD_INSTALL = "flex min-w-0 items-center gap-2 [&>input]:min-w-0 [&>input]:flex-1 [&>input]:font-mono"
export const MOD_FIELD = "flex min-w-0 max-w-[40em] self-stretch"
export const MOD_FIELD_INPUT = "w-full font-mono"

export const MODS_MANAGER = "@container mx-auto flex w-full max-w-5xl flex-col gap-5"
export const MOD_GROUP = "flex min-w-0 flex-col gap-2.5"
export const MOD_GROUP_HEAD = "flex min-h-7 items-center justify-between gap-3"
export const MOD_GROUP_LABEL = "m-0 font-sans text-meta font-medium normal-nums text-muted-foreground"
export const MOD_GRID = "grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3"
export const MOD_FEATURE =
  "grid items-start gap-4 rounded-md border-hairline border-border bg-card p-3.5 @min-[44rem]:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] @min-[44rem]:gap-6 @min-[44rem]:p-5 animate-blur-in motion-reduce:animate-none"
export const MOD_FEATURE_TEXT = "flex min-w-0 flex-col gap-3"
export const MOD_FEATURE_LINE = "m-0 font-sans text-title font-semibold text-foreground text-balance"
export const MOD_CARD = "flex min-w-0 flex-col gap-2.5 rounded-md border-hairline border-border bg-card px-3.5 py-3"
export const MOD_CARD_HEAD = "flex min-w-0 items-center gap-2.5"
export const MOD_CARD_MARK =
  "grid size-8 flex-none place-items-center rounded-sm bg-secondary font-mono text-meta font-semibold text-muted-foreground"
export const MOD_CARD_TEXT = "flex min-w-0 flex-1 flex-col"
export const MOD_CARD_NAME = "truncate font-sans text-body font-medium text-foreground"
export const MOD_CARD_META = "min-w-0 truncate font-sans text-meta text-subtle-foreground"
export const MOD_CARD_DESC = "m-0 line-clamp-2 font-sans text-meta text-muted-foreground"
export const MOD_CARD_ICON = "size-8 flex-none rounded-sm"
