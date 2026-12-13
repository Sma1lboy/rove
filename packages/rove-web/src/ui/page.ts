export const PAGE =
  "page min-h-0 flex-1 rounded-md border-hairline border-border bg-background px-4.5 py-3.5 focus:outline-none"
export const PAGE_SCROLL = `${PAGE} overflow-y-auto`
export const PAGE_TITLE = "page-title mx-0 mt-0 mb-1.5 font-sans text-title font-bold normal-nums"

export const PG_TOP =
  "flex items-baseline justify-between gap-4 panel-closed:pr-[var(--shell-inset-right,0px)] [&_.page-title]:m-0"
export const SOURCE_TOP = `${PG_TOP} flex-wrap gap-y-2`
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
  `grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2.5 gap-y-0.5 rounded-sm px-2.5 py-1.5 ${cursor ? "bg-selected" : ""}`
export const PG_ISSUE_LINE = "flex min-w-0 items-baseline gap-2.5"
export const PG_ISSUE_NUM = "whitespace-nowrap text-muted-foreground"
export const PG_ISSUE_SUB = "col-start-2 flex min-w-0 gap-2.5 text-meta leading-[inherit] text-muted-foreground"
export const PG_GROW = "min-w-0 flex-1 truncate"

export const RAIL_NAV = "flex max-h-[max(5rem,calc(100dvh-320px))] flex-col overflow-y-auto px-1.5 pb-2 narrow:px-2"
export const RAIL_FOOT = "flex flex-col border-t-hairline border-t-border px-1.5 py-1.5"
export const RAIL_FOOT_ROW = "relative flex flex-col"
export const RAIL_BAR_ICON = "size-5.5"
export const railNavRowClass = (active: boolean): string =>
  `flex min-h-(--rail-row) items-center rounded-sm px-2 py-0.5 text-left touch:min-h-10 narrow:min-h-13 narrow:text-(length:--fs-title) ${active ? "bg-selected text-foreground" : "text-muted-foreground hover:bg-accent"}`
export const RAIL_NAV_PLUS = "ml-auto -mr-[4.5px] grid size-5 flex-none place-items-center text-primary"
export const RAIL_NAV_ICON = "mr-2 size-4 flex-none"
export const RAIL_NAV_CUE = "ml-2 min-w-0 truncate text-meta text-subtle-foreground"
export const RAIL_NAV_BADGE =
  "ml-1.5 rounded-xs bg-primary-soft px-1 py-px font-mono text-meta leading-none text-primary uppercase"
