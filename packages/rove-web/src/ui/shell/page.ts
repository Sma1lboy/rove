export const PAGE =
  "page min-h-0 flex-1 rounded-md border-hairline border-border bg-background px-4.5 py-3.5 focus:outline-none narrow:rounded-none narrow:border-0 narrow:bg-transparent narrow:px-3 narrow:pt-0 narrow:pb-8"
export const PAGE_SCROLL = `${PAGE} overflow-y-auto`
export const PAGE_TITLE =
  "page-title mx-0 mt-0 mb-1.5 font-sans text-display leading-8 font-semibold normal-nums narrow:text-[28px] narrow:leading-[1.2]"

export const PAGE_COLUMN = "@container mx-auto w-full"
export const PAGE_COLUMN_FILL = "@container mx-auto flex min-h-0 w-full flex-1 flex-col"
export const PAGE_BODY = "mt-3"
export const PAGE_BODY_FILL = "mt-3 flex min-h-0 flex-1 flex-col"
export const PG_TOP =
  "flex flex-wrap items-start justify-between gap-x-4 gap-y-2 panel-closed:pr-[var(--shell-inset-right,0px)] [&_.page-title]:m-0"
export const PG_EMPTY =
  "my-10 flex animate-blur-in flex-col items-center gap-3 text-center font-sans text-body text-muted-foreground motion-reduce:animate-none"
export const PG_GROUP_LABEL =
  "m-0 flex items-center gap-2 px-2 pb-1 font-sans text-meta font-medium normal-nums text-muted-foreground"
export const PAGE_NOTE = "m-0 text-body text-muted-foreground"
export const PG_SUB = "m-0 text-meta text-muted-foreground"
export const pgHintClass = (mono: boolean): string => `min-w-0 truncate text-meta ${mono ? "" : "leading-[inherit]"}`
export const PG_ACTIONS = "flex flex-wrap items-center gap-2"
export const PG_ACTION_LINK = {
  row: "touch:after:-inset-x-0.75 touch:after:-inset-y-0.5",
  kanban: "touch:after:-inset-x-0.75 touch:after:-top-1.5 touch:after:-bottom-1",
  header: "touch:after:-inset-x-0.75 touch:after:-top-2.5 touch:after:-bottom-1.25",
} as const
export const PG_LIST = "flex flex-col"
export const PG_TOOLBAR = "mb-3 flex flex-wrap items-center justify-between gap-2 border-b-hairline border-line pb-3"
export const PG_NOTICE = "mx-0 mt-2 mb-0 text-meta leading-[inherit]"

export const pgRowClass = (cursor: boolean): string =>
  `flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-sm px-2 py-1.5 select-none ${cursor ? "bg-selected" : "hover:bg-accent"}`
export const PG_ROW_LINE = "flex min-w-0 items-center gap-2.5"
export const pgRowNameClass = (off: boolean): string =>
  `min-w-0 flex-1 truncate font-medium ${off ? "text-muted-foreground" : "text-foreground"}`
export const PG_ROW_WHEN = "flex flex-none items-center gap-2 whitespace-nowrap text-meta text-muted-foreground"
export const PG_ROW_SUB = "flex min-w-0 gap-2.5 text-meta text-muted-foreground"
export const pgRowActionsClass = (cursor: boolean): string =>
  `flex flex-none items-center gap-0.5 transition-opacity duration-120 motion-reduce:transition-none touch:opacity-100 ${cursor ? "" : "opacity-0 group-hover/row:opacity-100 focus-within:opacity-100"}`
export const PG_GROW = "min-w-0 flex-1 truncate"

export const RAIL_NAV = "flex max-h-[max(5rem,calc(100dvh-320px))] flex-col overflow-y-auto px-1.5 pb-2 narrow:px-2"
export const RAIL_FOOT = "flex flex-col border-t-hairline border-t-border px-1.5 py-1.5"
export const RAIL_FOOT_ROW = "relative flex flex-col"

export const RAIL_NAV_CUE = "ml-2 min-w-0 truncate text-meta text-subtle-foreground"
export const RAIL_NAV_BADGE =
  "ml-1.5 rounded-xs bg-primary-soft px-1 py-px font-sans text-meta leading-none text-primary uppercase"
