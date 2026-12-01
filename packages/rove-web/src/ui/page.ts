export const PAGE =
  "page min-h-0 flex-1 rounded-md border-hairline border-line bg-paper px-4.5 py-3.5 focus:outline-none"
export const PAGE_SCROLL = `${PAGE} overflow-y-auto`
export const PAGE_TITLE = "page-title mx-0 mt-0 mb-1.5 font-sans text-title font-bold normal-nums"

export const PG_TOP = "flex items-baseline justify-between gap-4 [&_.page-title]:m-0"
export const pgHintClass = (mono: boolean): string => `min-w-0 truncate text-meta ${mono ? "" : "leading-[inherit]"}`
export const PG_ACTIONS = "flex flex-wrap items-center gap-2"
export const PG_ACTION_LINK = {
  row: "touch:after:-inset-x-0.75 touch:after:-inset-y-0.5",
  kanban: "touch:after:-inset-x-0.75 touch:after:-top-1.5 touch:after:-bottom-1",
  header: "touch:after:-inset-x-0.75 touch:after:-top-2.5 touch:after:-bottom-1.25",
} as const
export const PG_LIST = "mt-2.5 flex flex-col gap-1.5"
export const PG_NOTICE = "mx-0 mt-2 mb-0 text-meta leading-[inherit]"

export const pgIssueClass = (cursor: boolean): string =>
  `flex cursor-pointer flex-col gap-0.5 rounded-sm px-2.5 py-1.5 ${cursor ? "bg-menu" : ""}`
export const PG_ISSUE_LINE = "flex min-w-0 items-baseline gap-2.5"
export const PG_ISSUE_NUM = "whitespace-nowrap text-muted"
export const PG_ISSUE_SUB = "flex gap-2.5 pl-[4ch] text-meta leading-[inherit] text-muted"
export const PG_GROW = "min-w-0 flex-1 truncate"

export const RAIL_NAV = "flex flex-col px-1.5 pb-2 narrow:px-2"
export const RAIL_FOOT = "flex flex-col border-t-hairline border-t-line px-1.5 py-1.5"
export const RAIL_FOOT_ROW = "relative flex flex-col"
export const RAIL_BAR_ICON =
  "size-5.5 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]"
export const railNavRowClass = (active: boolean): string =>
  `flex items-center rounded-sm px-2 py-0.75 text-left touch:min-h-10 narrow:min-h-13 narrow:text-(length:--fs-title) ${active ? "bg-menu text-ink" : "text-muted hover:bg-hover"}`
export const RAIL_NAV_PLUS =
  "ml-auto -mr-[4.5px] w-5 text-center font-sans text-display leading-none font-normal text-accent normal-nums"
export const RAIL_NAV_ICON =
  "mr-[7px] size-3.5 flex-none fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]"
export const RAIL_NAV_CUE = "ml-2 min-w-0 truncate text-meta text-subtle"
