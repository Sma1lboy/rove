export const EDITOR_HOST = "min-h-0 min-w-0 flex-1 overflow-hidden text-body"

export const SAVE_NOTE =
  "min-w-0 flex-1 truncate px-1 font-sans text-meta text-subtle-foreground data-[tone=error]:text-destructive"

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

export const DOC_PAGE_FRAME = "h-[44vh] w-full flex-none rounded-sm border-hairline border-border bg-white"
