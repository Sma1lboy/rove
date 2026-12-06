export const CALL_ROW = "flex min-h-0 min-w-0 flex-1"
export const CALL_MAIN = "flex min-h-0 min-w-0 flex-1 flex-col"

export const CALL_PANEL =
  "flex w-90 flex-none flex-col bg-surface font-sans text-body [border-left:var(--hairline)_solid_var(--line-faint)]"
export const CALL_HEAD = "flex min-h-8 items-center gap-2 px-3 pt-2 pb-1.5 font-mono text-meta text-muted"
export const CALL_TITLE = "min-w-0 flex-1 truncate text-ink"
export const callDot = (o: { speaking: boolean; on: boolean }): string =>
  `size-2 flex-none rounded-full ${o.speaking ? "bg-success motion-safe:animate-pulse" : o.on ? "bg-accent" : "bg-subtle"}`

export const CALL_LOG = "flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-2"
export const CALL_HEARD = "self-end max-w-[85%] rounded-md bg-inset px-2.5 py-1.5 text-ink"
export const CALL_PENDING = "self-end max-w-[85%] rounded-md bg-inset px-2.5 py-1.5 text-muted"
export const CALL_REPLY = "max-w-[92%] whitespace-pre-wrap text-ink"
export const CALL_DID = "max-w-full truncate font-mono text-meta text-subtle"
export const CALL_EMPTY = "m-auto max-w-64 text-center text-meta text-subtle"

export const CALL_FOOT = "flex flex-col gap-2 [border-top:var(--hairline)_solid_var(--line-faint)] px-3 pt-2.5 pb-3"
export const CALL_INTERIM = "min-h-5 text-muted italic"
export const CALL_ERROR = "text-meta text-error"
export const CALL_ACTIONS = "flex items-center gap-2"
export const CALL_METER = "h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-inset"
export const CALL_METER_FILL =
  "block h-full origin-left rounded-full bg-accent transition-transform duration-100 ease-linear motion-reduce:transition-none"
