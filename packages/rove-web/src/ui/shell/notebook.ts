export const NOTEBOOK =
  "@container min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-3 py-2 font-sans text-body"
export const NOTEBOOK_CELL =
  "grid grid-cols-[5ch_minmax(0,1fr)] gap-x-2 py-2 [content-visibility:auto] @max-md:grid-cols-[minmax(0,1fr)]"
export const NOTEBOOK_COUNT =
  "pt-2 text-right font-mono text-meta leading-[1.45] text-subtle-foreground tabular-nums select-none empty:@max-md:hidden @max-md:pt-0 @max-md:pb-0.5 @max-md:text-left"
export const NOTEBOOK_CODE =
  "m-0 overflow-x-auto rounded-sm border-hairline border-border bg-secondary px-2.5 py-2 font-mono text-meta leading-[1.45] select-text touch:whitespace-pre-wrap touch:wrap-anywhere"
export const NOTEBOOK_COPY =
  "absolute top-0.5 right-0.5 flex rounded-sm bg-secondary opacity-0 group-hover/code:opacity-100 focus-within:opacity-100 has-data-copied:opacity-100 touch:opacity-100 touch:@max-md:-top-7.5 touch:@max-md:right-0 touch:@max-md:bg-transparent"
export const NOTEBOOK_TEXT =
  "m-0 max-h-105 overflow-auto font-mono text-meta leading-[1.45] whitespace-pre-wrap text-foreground select-text wrap-anywhere"
export const NOTEBOOK_FRAME = "block w-full border-none bg-transparent [color-scheme:inherit]"
