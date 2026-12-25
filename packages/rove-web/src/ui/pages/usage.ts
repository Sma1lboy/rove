export const USG_PAGE = "flex flex-col font-mono text-meta leading-[1.5]"

export const USG_TOP = "flex flex-wrap items-end justify-between gap-x-[4ch] gap-y-2"
export const USG_MARK = "m-0 text-title font-bold tracking-[0.02em]"
export const USG_CAPS = "font-bold tracking-code uppercase"
export const USG_DIM = "text-muted-foreground"
export const USG_FAINT = "text-subtle-foreground"
export const USG_RULE = "my-4 border-t-hairline border-dashed! border-border-strong"
export const USG_HEAD = `m-0 mb-1.5 text-meta text-muted-foreground ${USG_CAPS}`
export const USG_HEAD_SPLIT = `${USG_HEAD} flex flex-wrap items-baseline justify-between gap-x-[4ch]`

export const USG_LEAD = "flex flex-wrap items-start gap-x-[8ch] gap-y-4"
export const USG_LEAD_CHART = "min-w-[min(100%,36ch)] flex-1"
export const USG_TOTAL = "text-[3.5rem] leading-none font-bold tracking-[-0.03em]"

export const USG_COLS = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,34ch),1fr))] items-start gap-x-[6ch] gap-y-5"

export const USG_LINE = "flex min-w-0 items-baseline gap-[1ch] whitespace-nowrap"
export const USG_NAME = "min-w-0 truncate"
export const USG_ACCOUNT_NAME = `${USG_NAME} p-1 -m-1`
export const USG_LEADER = "min-w-[2ch] flex-1 -translate-y-0.75 border-b-hairline border-dotted! border-border-strong"
export const USG_USD =
  "inline-block min-w-[11ch] pl-[2ch] text-right text-subtle-foreground narrow:min-w-[8ch] narrow:pl-[1ch]"
export const USG_SUB = "pl-[2ch] text-subtle-foreground"
export const USG_ITEM = "-mx-[1ch] block rounded-item px-[1ch] py-0.5 text-left"
export const USG_ITEM_OPEN = `${USG_ITEM} w-[calc(100%+2ch)] cursor-pointer hover:bg-accent focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring`

export const USG_DAY =
  "grid grid-cols-[6ch_minmax(0,1fr)_5ch_5ch_8ch] items-center gap-x-[2ch] py-0.5 whitespace-nowrap"
export const USG_BAR = "flex h-2.5 w-(--fill) min-w-0.5 gap-px"
export const USG_SEG = "min-w-0.5 basis-0"
export const USG_ENGINE_TONES = ["bg-primary", "bg-info", "bg-merged", "bg-subtle-foreground"] as const
export const USG_LEGEND = "flex flex-wrap gap-x-[2ch] font-normal tracking-normal normal-case"
export const USG_SWATCH = "mr-[1ch] inline-block size-2 align-baseline"

export const USG_QUOTA_HEAD = "mb-2 flex flex-wrap items-center justify-between gap-x-[4ch] gap-y-1"
export const USG_QUOTA_TOOLS = "flex items-center gap-[1ch]"
export const USG_CARDS = "columns-[56ch] gap-4"
export const USG_CARD =
  "mb-4 flex min-w-0 break-inside-avoid flex-col gap-1.5 rounded-panel outline-hairline outline-border/60 bg-panel p-4"
export const USG_CARD_HEAD = "flex items-baseline justify-between gap-[2ch]"
const USG_ROW = "flex w-full flex-wrap items-center gap-x-[2ch] rounded-item py-0.5 text-left whitespace-nowrap"
export const USG_ROW_OPEN = `${USG_ROW} hover:bg-accent`
export const USG_ROW_NAME = "flex min-w-[min(100%,20ch)] flex-1 items-center gap-[1ch]"
export const USG_ROW_NAME_TIGHT = `${USG_ROW_NAME} narrow:min-w-full`
export const USG_AVG = `${USG_ROW} mb-0.5 border-b-hairline border-border pb-1.5`
export const USG_AVG_NAME = "min-w-[min(100%,20ch)] flex-1 truncate pl-[calc(0.625rem+1ch)] text-muted-foreground"
export const USG_CELLS = "ml-auto flex gap-x-[2ch]"
export const USG_CELL = "grid w-[15ch] grid-cols-[3ch_minmax(3ch,1fr)_5ch] items-center gap-x-[1ch] whitespace-nowrap"
const USG_WINDOWS_BASE = "grid items-center gap-x-[2ch] gap-y-0.5 pb-1.5 whitespace-nowrap"
const USG_WINDOWS_3 = "grid-cols-[auto_minmax(4ch,1fr)_5ch]"
const USG_WINDOWS_4 = "grid-cols-[auto_minmax(4ch,1fr)_5ch_auto] narrow:grid-cols-[auto_minmax(4ch,1fr)_5ch]"
export const usgWindows = (dated: boolean, inset: boolean): string =>
  `${USG_WINDOWS_BASE} ${dated ? USG_WINDOWS_4 : USG_WINDOWS_3} ${inset ? "pl-[calc(0.625rem+1ch)]" : ""}`
export const USG_WINDOW = "col-span-full grid grid-cols-subgrid items-center"
export const USG_WINDOW_HINT = "col-span-full whitespace-normal"
export const USG_WINDOW_RESET = "text-right text-subtle-foreground narrow:col-span-full narrow:text-left"
export const USG_PACE = "col-span-full text-right text-warning narrow:text-left"
export const USG_LIVE = "text-success"
export const USG_SPENT = "opacity-55"

export const USG_BARCODE = "flex h-9 flex-none items-stretch text-foreground"
export const USG_STRIPE = "flex-none bg-current"
export const USG_FOOT = "flex flex-wrap items-baseline justify-between gap-x-[4ch] gap-y-1 text-subtle-foreground"

export const USG_FIGURES = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,16ch),1fr))] gap-x-[4ch] gap-y-3"
export const USG_FIGURE = "text-display leading-tight font-bold tracking-[-0.01em] text-foreground"
export const USG_NOTE = "mt-1.5 text-subtle-foreground"
export const USG_HEAT = "grid grid-cols-21 gap-0.75"
const USG_HEAT_LEVELS = ["bg-secondary", "bg-primary/25", "bg-primary/50", "bg-primary/75", "bg-primary"] as const
export const usgHeatCell = (level: number): string =>
  `aspect-square rounded-[2px] ${USG_HEAT_LEVELS[level] ?? USG_HEAT_LEVELS[0]}`
export const USG_HEAT_SCALE = "mt-2 flex items-center gap-1 text-subtle-foreground"
export const USG_DAY_ROW = `${USG_ROW_OPEN} grid grid-cols-[auto_minmax(0,1fr)_9ch] flex-nowrap gap-x-[1ch]`
export const USG_ENGINES = `${USG_COLS} mt-3`
export const USG_FOLD = "-mx-[1ch]"
export const USG_FOLDED = "px-[1ch]"
export const USG_CHILDREN = "pr-[1ch] pb-1 pl-[calc(0.625rem+2ch)]"
export const USG_MORE = `${USG_ROW_OPEN} pl-[2ch] touch:min-h-10 text-subtle-foreground hover:text-foreground`
export const USG_BREAKDOWN = "grid gap-y-1 pt-0.5 pb-2 pl-[calc(0.625rem+1ch)]"
