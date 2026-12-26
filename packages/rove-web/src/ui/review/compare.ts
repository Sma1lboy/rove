export const CMP_PROMPT =
  "m-0 line-clamp-4 max-w-[90ch] whitespace-pre-wrap wrap-anywhere rounded-item bg-secondary px-3 py-2 text-foreground"
export const CMP_GRID =
  "grid not-first:mt-3 grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-stretch gap-3"
export const cmpColumnClass = (kept: boolean): string =>
  `flex min-w-0 flex-col gap-2 rounded-panel border-hairline bg-secondary px-4 pt-3 pb-4 ${kept ? "border-primary" : "border-transparent"}`
export const CMP_HEAD = "flex min-w-0 items-center gap-2"
export const CMP_ENGINE = "min-w-0 truncate font-semibold"
export const CMP_BRANCH = "truncate font-mono text-meta text-muted-foreground"
export const CMP_REPLY = "m-0 line-clamp-4 whitespace-pre-wrap wrap-anywhere"
export const CMP_SUMMARY = "m-0 flex flex-wrap items-center gap-2 font-sans text-meta text-muted-foreground"
export const CMP_DIFF =
  "group/preview @container/preview -mx-4 max-h-[min(60vh,40rem)] min-h-0 overflow-x-hidden overflow-y-auto bg-background py-1 font-mono text-meta/normal [&>:first-child]:mt-0 [&>:first-child]:border-t-0"
export const CMP_DIFF_FILE = "group w-full text-left"
export const CMP_DIFF_NAME = "min-w-0 truncate group-hover:underline"
export const CMP_ACTIONS = "flex min-h-7.5 flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-sans text-meta"

export const ATTEMPTS_STRIP =
  "flex min-w-0 flex-wrap items-center gap-x-4 gap-y-0.5 px-2 py-1 font-sans text-meta touch:gap-y-2"
