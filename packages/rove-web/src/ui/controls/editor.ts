import { BROWSER_BAR } from "../shell/panel.ts"

export const EDITOR_HOST = "min-h-0 min-w-0 flex-1 overflow-hidden text-body"

export const SAVE_NOTE =
  "min-w-0 flex-auto truncate px-1 font-sans text-meta text-subtle-foreground data-tone:whitespace-normal data-tone:[overflow-wrap:anywhere] data-[tone=error]:text-destructive"

export const COMPARE_TEXT =
  "@container/preview max-h-[60vh] min-h-0 overflow-y-auto rounded-sm border-hairline border-border py-1 font-mono text-meta leading-[1.5]"

export const DOC_TEXT =
  "min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-10 font-sans text-body select-text [&_*::highlight(doc-note)]:bg-primary-soft"

export const DOC_LIST = "flex max-h-44 flex-col overflow-y-auto"

export const DOC_VERSIONS = "m-0 flex min-h-0 flex-1 list-none flex-col gap-0.5 overflow-y-auto px-1 pt-1 pb-10"

export const DOC_CHANGE = "flex flex-col"

export const DOC_CHANGES =
  "@container/preview mx-2 my-1 max-h-[50vh] min-h-0 overflow-y-auto rounded-sm border-hairline border-border py-1 font-mono text-meta leading-[1.5]"

export const DOC_VERSION_ACTIONS = "flex flex-wrap gap-1.5 px-2 pt-1 pb-2"

export const DOC_FILES = "flex max-h-44 flex-none flex-col overflow-y-auto rounded-sm border-hairline border-border p-1"

export const DOC_PAGE_FRAME = "h-[44vh] min-h-40 w-full shrink rounded-sm border-hairline border-border bg-white"

export const SOURCE_BAR =
  "flex flex-none items-center gap-x-3 px-2.5 py-1 w-narrow:order-last w-narrow:gap-x-1 w-narrow:border-t-hairline w-narrow:border-border w-narrow:bg-background"

export const DOC_BAR = `${BROWSER_BAR} px-2 has-[output[data-tone]]:flex-wrap`

export const DOC_NOTE =
  "flex min-w-0 flex-1 has-[output[data-tone]]:order-last has-[output[data-tone]]:basis-full has-[output[data-tone]]:pt-1"

export const DOC_TOOLS =
  "hidden flex-none items-center border-t-hairline border-border bg-background px-2.5 py-1 w-narrow:flex touch:flex"

export const SOURCE_FIND = "flex flex-col gap-0.5 px-2 py-1 font-sans"
export const FIND_ROW = "flex min-w-0 items-center gap-0.5"
export const FIND_WORDS = "min-w-0 flex-1 touch:[&_input]:min-h-11"
export const FIND_COUNT = "min-w-12 flex-none px-1 text-center text-meta text-subtle-foreground tabular-nums"
export const FIND_HIT = "touch:min-h-11 touch:min-w-11 justify-center"
export const FIND_WORD = `${FIND_HIT} px-1`
export const FIND_FIELD =
  "min-h-8 min-w-0 flex-1 rounded-sm border-hairline border-border/60 bg-transparent px-2.5 font-sans text-meta text-foreground placeholder:text-subtle-foreground hover:border-border focus:border-border-strong focus-visible:outline-none touch:min-h-11 narrow:text-body"
