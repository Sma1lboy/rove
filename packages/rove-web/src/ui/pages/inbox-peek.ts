import { FIELD_EDGE } from "@sma1lboy/rove-ui/recipes.ts"
export const PEEK = "mx-2.5 mt-0.5 mb-1.5 flex min-w-0 flex-col gap-1.5 font-sans text-meta"
export const PEEK_TAIL =
  "m-0 max-h-60 overflow-y-auto rounded-sm border-hairline border-border bg-secondary px-2 py-1.5 text-foreground whitespace-pre-wrap wrap-anywhere"
export const PEEK_CONTEXT =
  "m-0 max-h-48 overflow-y-auto whitespace-pre-wrap wrap-anywhere border-l-2 border-l-border pl-2 text-meta text-muted-foreground"
export const PEEK_HANDOFF = "m-0 flex min-w-0 items-baseline gap-2 text-foreground"
export const PEEK_HANDOFF_LABEL = "flex-none text-subtle"
export const PEEK_HANDOFF_SUMMARY = "min-w-0 flex-1 line-clamp-2 wrap-anywhere"
export const PEEK_HANDOFF_STATS = "flex flex-none gap-1.5 tabular-nums"
export const PEEK_QUESTION = "m-0 whitespace-pre-wrap wrap-anywhere text-foreground"
export const PEEK_CHOICES = "flex flex-wrap items-center gap-x-3 gap-y-1"
export const PEEK_REPLY = "flex min-w-0 items-end gap-2"
export const PEEK_FIELD = `max-h-40 min-w-0 scroll-my-3 flex-1 rounded-sm ${FIELD_EDGE} bg-background px-2 py-1.5 font-sans text-foreground focus-visible:outline-none touch:min-h-10 touch:text-display`
