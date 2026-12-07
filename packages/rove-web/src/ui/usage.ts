export const USG_PAGE = "mx-auto flex max-w-[76rem] flex-col font-mono text-meta leading-[1.5]"

export const USG_TOP = "flex items-end justify-between gap-[4ch]"
export const USG_MARK = "m-0 text-title font-bold tracking-[0.02em]"
export const USG_CAPS = "font-bold tracking-code uppercase"
export const USG_DIM = "text-muted"
export const USG_FAINT = "text-subtle"
export const USG_RULE = "my-4 border-t-hairline border-dashed! border-line-active"
export const USG_HEAD = `m-0 mb-1.5 text-meta text-muted ${USG_CAPS}`
export const USG_HEAD_SPLIT = `${USG_HEAD} flex flex-wrap items-baseline justify-between gap-x-[4ch]`

export const USG_LEAD = "flex flex-wrap items-start gap-x-[8ch] gap-y-4"
export const USG_LEAD_CHART = "min-w-[min(100%,36ch)] flex-1"
export const USG_TOTAL = "text-[3.5rem] leading-none font-bold tracking-[-0.03em]"

export const USG_COLS = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,34ch),1fr))] items-start gap-x-[6ch] gap-y-5"

export const USG_LINE = "flex min-w-0 items-baseline gap-[1ch] whitespace-nowrap"
export const USG_NAME = "min-w-0 truncate"
export const USG_LEADER = "min-w-[2ch] flex-1 -translate-y-0.75 border-b-hairline border-dotted! border-line-active"
export const USG_SUB = "pl-[2ch] text-subtle"
export const USG_ITEM = "-mx-[1ch] block rounded-sm px-[1ch] py-0.5 text-left"
export const USG_ITEM_OPEN = `${USG_ITEM} w-[calc(100%+2ch)] cursor-pointer hover:bg-hover focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-focus`

export const USG_DAY =
  "grid grid-cols-[6ch_minmax(0,1fr)_5ch_5ch_8ch] items-center gap-x-[2ch] py-0.5 whitespace-nowrap"
export const USG_BAR = "flex h-2.5 w-(--fill) min-w-0.5 gap-px"
export const USG_SEG = "min-w-0.5 basis-0"
export const USG_ENGINE_TONES = ["bg-accent", "bg-info", "bg-merged", "bg-subtle"] as const
export const USG_LEGEND = "flex flex-wrap gap-x-[2ch] font-normal tracking-normal normal-case"
export const USG_SWATCH = "mr-[1ch] inline-block size-2 align-baseline"

export const USG_QUOTA_HEAD = "mb-2 flex flex-wrap items-center justify-between gap-x-[4ch] gap-y-1"
export const USG_QUOTA_TOOLS = "flex items-center gap-[1ch]"
export const USG_CARDS = "columns-[56ch] gap-4"
export const USG_CARD =
  "mb-4 flex min-w-0 break-inside-avoid flex-col gap-1.5 rounded-sm border-hairline border-line-active p-3"
export const USG_CARD_HEAD = "flex items-baseline justify-between gap-[2ch]"
const USG_ROW = "flex w-full flex-wrap items-center gap-x-[2ch] rounded-sm py-0.5 text-left whitespace-nowrap"
export const USG_ROW_OPEN = `${USG_ROW} hover:bg-hover`
export const USG_ROW_NAME = "flex min-w-[min(100%,20ch)] flex-1 items-center gap-[1ch]"
export const USG_ROW_NAME_TIGHT = `${USG_ROW_NAME} narrow:min-w-full`
export const USG_AVG = `${USG_ROW} mb-0.5 border-b-hairline border-line pb-1.5`
export const USG_AVG_NAME = "min-w-[min(100%,20ch)] flex-1 truncate pl-[calc(0.625rem+1ch)] text-muted"
export const USG_CELLS = "ml-auto flex gap-x-[2ch]"
export const USG_CELL = "grid w-[15ch] grid-cols-[3ch_minmax(3ch,1fr)_5ch] items-center gap-x-[1ch] whitespace-nowrap"
const USG_WINDOWS_BASE = "grid items-center gap-x-[2ch] gap-y-0.5 pb-1.5 whitespace-nowrap"
const USG_WINDOWS_3 = "grid-cols-[auto_minmax(4ch,1fr)_5ch]"
const USG_WINDOWS_4 = "grid-cols-[auto_minmax(4ch,1fr)_5ch_auto] narrow:grid-cols-[auto_minmax(4ch,1fr)_5ch]"
export const usgWindows = (dated: boolean, inset: boolean): string =>
  `${USG_WINDOWS_BASE} ${dated ? USG_WINDOWS_4 : USG_WINDOWS_3} ${inset ? "pl-[calc(0.625rem+1ch)]" : ""}`
export const USG_WINDOW = "col-span-full grid grid-cols-subgrid items-center"
export const USG_WINDOW_RESET = "text-right text-subtle narrow:col-span-full narrow:text-left"
export const USG_PACE = "col-span-full text-right text-warning narrow:text-left"
export const USG_FOLD =
  "grid transition-[grid-template-rows,opacity] duration-180 ease-snap motion-reduce:transition-none"
export const USG_FOLD_OPEN = `${USG_FOLD} grid-rows-[1fr]`
export const USG_FOLD_SHUT = `${USG_FOLD} grid-rows-[0fr] opacity-0`
export const USG_FOLD_BODY = "min-h-0 overflow-hidden"
export const USG_SWAP = "animate-blur-in motion-reduce:animate-none"
export const USG_LIVE = "text-success"
export const USG_SPENT = "opacity-55"

export const USG_BARCODE = "flex h-9 flex-none items-stretch text-ink"
export const USG_STRIPE = "flex-none bg-current"
export const USG_FOOT = "flex flex-wrap items-baseline justify-between gap-x-[4ch] gap-y-1 text-subtle"
