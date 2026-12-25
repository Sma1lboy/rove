export const SEARCH_HEAD =
  "mx-2.5 mt-2 mb-0.5 font-sans text-meta font-medium normal-nums text-muted-foreground first:mt-0"
export const SEARCH_NOTE = "mx-2.5 my-1 text-meta text-muted-foreground [overflow-wrap:anywhere]"
export const searchRowClass = (selected: boolean): string =>
  `flex w-full min-w-0 cursor-pointer flex-col gap-0.5 rounded-item px-2.5 py-1.5 text-left text-foreground [font:inherit] touch:py-2.5 ${selected ? "is-selected bg-accent" : ""}`
export const SEARCH_ROW_HEAD = "flex min-w-0 items-baseline gap-2"
export const SEARCH_ROW_TITLE = "min-w-0 flex-1 truncate text-body"
export const SEARCH_ROW_META = "whitespace-nowrap text-meta text-muted-foreground"
export const SEARCH_SNIPPET = "text-meta text-muted-foreground [overflow-wrap:anywhere]"
export const SEARCH_LINE_NO = "min-w-[5ch] flex-none text-right font-mono text-meta text-subtle-foreground tabular-nums"
export const SEARCH_MARK = "rounded-xs bg-primary/25 text-foreground"
