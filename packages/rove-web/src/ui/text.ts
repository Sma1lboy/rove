export const PLACEHOLDER_LINE = "mx-2.5 my-3 font-mono text-meta text-subtle"

export const HINT = "font-sans text-meta text-subtle"

export const BRIEF =
  "m-0 max-h-[38vh] overflow-auto rounded-sm border-hairline border-line bg-paper px-3 py-2.5 font-mono text-meta leading-[1.5] whitespace-pre-wrap wrap-anywhere"

export const INSET_BOX = "flex flex-col gap-2 rounded-sm border-hairline border-line bg-paper px-3 py-2.5"

export const NOTES = "flex max-h-[44vh] flex-col gap-2 overflow-y-auto"
export const noteClass = (selected: boolean): string =>
  `flex w-full flex-col gap-0.5 rounded-sm px-2.5 py-1.5 text-left focus-visible:bg-accent-soft focus-visible:outline-none ${selected ? "bg-accent-soft" : ""}`

export const SUGGEST_LIST =
  "mx-0 mt-1 mb-0 max-h-47 list-none overflow-y-auto rounded-sm border-hairline border-line bg-inset p-0.5 font-mono text-meta"
export const suggestRowClass = (o: { readonly cursor: boolean; readonly accent: boolean }): string =>
  `block w-full cursor-pointer overflow-hidden rounded-[calc(var(--radius-sm)-2px)] px-2 py-0.75 text-left text-ellipsis whitespace-nowrap [font:inherit] touch:py-2.5 ${o.cursor ? "bg-hover" : ""} ${o.accent ? "text-accent" : o.cursor ? "text-ink" : "text-muted"}`

export const KICKER = "m-0 font-sans text-meta font-medium normal-nums"

export const LINK = "link text-accent hover:underline touch-hit"

export const FIELD_EDGE =
  "border-hairline border-line/60 hover:not-focus-within:border-line focus-within:border-line-active"
export const COMPOSER_FRAME = `rounded-md ${FIELD_EDGE} bg-surface/65`
export const FIELD_FRAME = `rounded-sm ${FIELD_EDGE} bg-transparent text-ink placeholder:text-subtle focus-visible:outline-none`
export const INPUT_FRAME = `${FIELD_FRAME} font-mono text-meta font-normal normal-nums`
export const INPUT = `${INPUT_FRAME} w-full px-2.5 py-2`

export const EMPTY = "px-2.5 py-4 font-mono text-size-meta [&_p]:mx-0 [&_p]:mt-0 [&_p]:mb-1"

export const ACTIONS =
  "actions flex items-center justify-end gap-3.5 w-narrow:grid w-narrow:auto-cols-fr w-narrow:grid-flow-col w-narrow:items-stretch w-narrow:gap-2.5 w-narrow:[&>:is(a,button)]:inline-flex w-narrow:[&>:is(a,button)]:min-h-11! w-narrow:[&>:is(a,button)]:items-center w-narrow:[&>:is(a,button)]:justify-center w-narrow:[&>:is(a,button)]:px-3.5 w-narrow:[&>:is(a,button)]:py-1.5 w-narrow:[&>:is(a,button)]:text-center w-narrow:[&>:is(a,button)]:text-body w-narrow:[&>.link]:rounded-sm w-narrow:[&>.link]:border-hairline w-narrow:[&>.link]:border-line w-narrow:[&>.link]:bg-inset w-narrow:[&>.link]:text-ink w-narrow:[&>.link]:no-underline! w-narrow:[&>.link]:active:scale-97 w-narrow:[&>.link]:motion-reduce:active:scale-none"
