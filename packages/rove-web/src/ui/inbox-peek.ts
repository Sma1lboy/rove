import { FIELD_EDGE } from "./text.ts"
export const PEEK = "mx-2.5 mt-0.5 mb-1.5 flex min-w-0 flex-col gap-1.5 font-mono text-meta"
export const PEEK_TAIL =
  "m-0 max-h-60 overflow-y-auto rounded-sm border-hairline border-border bg-secondary px-2 py-1.5 text-foreground whitespace-pre-wrap wrap-anywhere"
export const PEEK_CONTEXT =
  "m-0 max-h-48 overflow-y-auto whitespace-pre-wrap wrap-anywhere border-l-2 border-l-border pl-2 text-meta text-muted-foreground"
export const PEEK_QUESTION = "m-0 whitespace-pre-wrap wrap-anywhere text-foreground"
export const PEEK_CHOICES = "flex flex-wrap items-center gap-x-3 gap-y-1"
export const PEEK_REPLY = "flex min-w-0 items-center gap-2"
export const PEEK_FIELD = `min-w-0 flex-1 rounded-sm ${FIELD_EDGE} bg-background px-2 py-1.5 font-mono text-foreground focus-visible:outline-none touch:min-h-10 touch:text-display`
