export const EDITOR_HOST = "min-h-0 min-w-0 flex-1 overflow-hidden text-body"

export const SAVE_NOTE =
  "min-w-0 flex-auto truncate px-1 font-sans text-meta text-subtle-foreground data-tone:whitespace-normal data-tone:[overflow-wrap:anywhere] data-[tone=error]:text-destructive"

export const COMPARE_TEXT =
  "@container/preview max-h-[60vh] min-h-0 overflow-y-auto rounded-sm border-hairline border-border py-1 font-mono text-meta leading-[1.5]"

export const DOC_TEXT =
  "min-h-0 flex-1 overflow-y-auto scroll-pt-[50px] px-7 pt-[50px] pb-24 font-sans text-body leading-[round(1.7em,1px)] tracking-[0.008em] select-text @min-[560px]/doc:px-[max(50.5px,calc((100%-720px)/2))] touch:px-4 touch:pt-16 [&_::selection]:bg-(--doc-selection) [&_*::highlight(doc-note)]:bg-primary-soft [&_:is(p,ul,ol,blockquote,table)]:my-[14px]! [&_li_:is(p,ul,ol)]:my-0! [&_:is(ul,ol)]:gap-2! [&_:is(ul,ol)]:pl-[1.58em]! [&_:is(h1,h2,h3,h4,h5,h6)]:mt-7! [&_:is(h1,h2,h3,h4,h5,h6)]:mb-3! [&_:is(h1,h2,h3,h4,h5,h6)]:leading-[1.3]! [&_[data-level='1']]:text-[2em] [&_[data-level='2']]:text-[1.5em] [&_[data-level='3']]:text-[1.25em] w-narrow:[&_[data-level='1']]:text-[1.6em] w-narrow:[&_[data-level='2']]:text-[1.35em] [&>div>div]:leading-[round(1.7em,1px)] [&>div>div:first-child>div>:first-child]:mt-0! [&_hr]:my-6! [&_img]:rounded-[5px]"

export const DOC_LIST = "flex max-h-44 flex-col overflow-y-auto"

export const DOC_VERSIONS = "m-0 flex min-h-0 flex-1 list-none flex-col gap-0.5 overflow-y-auto px-1 pt-1 pb-10"

export const DOC_CHANGE = "flex flex-col"

export const DOC_CHANGES =
  "@container/preview mx-2 my-1 max-h-[50vh] min-h-0 overflow-y-auto rounded-sm border-hairline border-border py-1 font-mono text-meta leading-[1.5]"

export const DOC_VERSION_ACTIONS = "flex flex-wrap gap-1.5 px-2 py-1"

export const DOC_FILES =
  "flex h-44 flex-none flex-col overflow-y-auto rounded-sm border-hairline border-border p-1 [&>p]:px-1.5 [&>p]:py-1"

export const DOC_PAGE_FRAME = "h-[44vh] min-h-40 w-full shrink rounded-sm border-hairline border-border bg-white"

export const SOURCE_BAR =
  "flex flex-none items-center gap-x-3 px-2.5 py-1 w-narrow:order-last w-narrow:gap-x-1 w-narrow:border-t-hairline w-narrow:border-border w-narrow:bg-background"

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
