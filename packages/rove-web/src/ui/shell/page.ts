export const PAGE = "page min-h-0 flex-1 px-5.5 pt-5.5 pb-4.5 focus:outline-none narrow:px-3 narrow:pt-0 narrow:pb-8"
export const PAGE_SCROLL = `${PAGE} overflow-y-auto`
export const PAGE_TITLE =
  "page-title mx-0 mt-0 mb-1.5 font-sans text-display leading-8 font-semibold normal-nums narrow:text-[28px] narrow:leading-[1.2]"

export const PAGE_COLUMN = "@container mx-auto w-full"
export const PAGE_COLUMN_FILL = "@container mx-auto flex min-h-0 w-full flex-1 flex-col"
export const PAGE_BODY = "mt-3"
export const PAGE_BODY_FILL = "mt-3 flex min-h-0 flex-1 flex-col"
export const PG_TOP =
  "flex flex-wrap items-start justify-between gap-x-4 gap-y-2 panel-closed:pr-[var(--shell-inset-right,0px)] [&_.page-title]:m-0"
export const ON_CANVAS = "[&_:is(button:not([role=tab],[role=radio]),input)]:[--inset:var(--panel)]"
export const PG_EMPTY = `my-10 flex animate-blur-in flex-col items-center gap-3 text-center font-sans text-body text-muted-foreground motion-reduce:animate-none ${ON_CANVAS}`
export const PG_GROUP_LABEL =
  "m-0 flex items-center gap-2 px-2 pb-1 font-sans text-meta font-medium normal-nums text-muted-foreground narrow:px-4"
export const PAGE_NOTE = "m-0 text-body text-muted-foreground"
export const PG_SUB = "m-0 text-meta text-muted-foreground"
export const PG_ACTIONS = `flex flex-wrap items-center gap-2 ${ON_CANVAS}`
export const PG_CARD = "narrow:flex-none narrow:overflow-hidden narrow:rounded-panel narrow:bg-panel"
export const PG_CARD_ROW =
  "narrow:not-first:before:pointer-events-none narrow:not-first:before:absolute narrow:not-first:before:top-0 narrow:not-first:before:right-0 narrow:not-first:before:border-t-hairline narrow:not-first:before:border-border narrow:relative narrow:rounded-none narrow:border-0"
export const PG_LIST = `flex flex-col ${PG_CARD}`
export const PG_TOOLBAR = `mb-3 flex flex-wrap items-center justify-between gap-2 border-b-hairline border-line pb-3 narrow:mb-0 narrow:border-0 narrow:pb-0 ${ON_CANVAS}`
export const PG_NOTICE = "mx-0 mt-2 mb-0 text-meta leading-[inherit]"

export const pgRowClass = (cursor: boolean): string =>
  `flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-item px-2 py-1.5 select-none ${PG_CARD_ROW} narrow:min-h-16 narrow:justify-center narrow:px-4 narrow:py-2.5 narrow:not-first:before:left-4 narrow:active:bg-accent ${cursor ? "bg-selected" : "hover:bg-accent"}`
export const PG_ROW_LINE = "flex min-w-0 items-center gap-2.5"
export const pgRowNameClass = (off: boolean): string =>
  `min-w-0 flex-1 truncate font-medium narrow:text-title narrow:leading-[1.25] narrow:font-normal ${off ? "text-muted-foreground" : "text-foreground"}`
export const PG_ROW_WHEN = "flex flex-none items-center gap-2 whitespace-nowrap text-meta text-muted-foreground"
export const PG_ROW_MARK = "flex size-[11px] flex-none items-center justify-center narrow:size-4"
export const PG_ROW_SUB = "flex min-w-0 gap-2.5 text-meta text-muted-foreground"
export const pgRowActionsClass = (cursor: boolean): string =>
  `flex flex-none items-center gap-0.5 transition-opacity duration-120 motion-reduce:transition-none touch:opacity-100 ${cursor ? "" : "opacity-0 group-hover/row:opacity-100 focus-within:opacity-100"}`
export const PG_GROW = "min-w-0 flex-1 truncate"

export const RAIL_NAV = "flex max-h-[max(5rem,calc(100dvh-320px))] flex-col overflow-y-auto px-1.5 pb-2 narrow:px-2"
export const RAIL_FOOT = "flex flex-col border-t-hairline border-t-border px-1.5 py-1.5"
export const RAIL_FOOT_ROW = "relative flex flex-col"

export const RAIL_NAV_CUE = "ml-2 min-w-0 truncate text-meta text-subtle-foreground"
export const RAIL_NAV_BADGE =
  "ml-1.5 rounded-control bg-primary-soft px-1.5 py-0.5 font-sans text-meta leading-none text-primary uppercase"

export const ISSUE_SHEET = "flex flex-col gap-1.5 px-5 pt-1"
export const ISSUE_SHEET_TITLE = "m-0 font-sans text-display font-semibold text-foreground wrap-anywhere"
export const ISSUE_SHEET_META = "m-0 font-sans text-body text-muted-foreground wrap-anywhere last-of-type:mb-3"
