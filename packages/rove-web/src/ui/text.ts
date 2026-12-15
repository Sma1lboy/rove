import { FIELD_EDGE, FIELD_FRAME } from "@sma1lboy/rove-ui/recipes.ts"

export { FIELD_EDGE, FIELD_FRAME }
export { ACTIONS, INPUT, INPUT_FRAME, LINK } from "@sma1lboy/rove-ui/dialog-recipes.ts"

export const PLACEHOLDER_LINE = "mx-2.5 my-3 font-mono text-meta text-subtle-foreground"

export const HINT = "font-sans text-meta text-subtle-foreground"

export const BRIEF =
  "m-0 max-h-[38vh] overflow-auto rounded-sm border-hairline border-border bg-background px-3 py-2.5 font-mono text-meta leading-[1.5] whitespace-pre-wrap wrap-anywhere"

export const INSET_BOX = "flex flex-col gap-2 rounded-sm border-hairline border-border bg-background px-3 py-2.5"

export const NOTES = "flex max-h-[44vh] flex-col gap-2 overflow-y-auto"
export const noteClass = (selected: boolean): string =>
  `flex w-full flex-col gap-0.5 rounded-sm px-2.5 py-1.5 text-left focus-visible:bg-primary-soft focus-visible:outline-none ${selected ? "bg-primary-soft" : ""}`

export const SUGGEST_LIST =
  "mx-0 mt-1 mb-0 max-h-47 list-none overflow-y-auto rounded-sm border-hairline border-border bg-secondary p-0.5 font-mono text-meta"
export const suggestRowClass = (o: { readonly cursor: boolean; readonly accent: boolean }): string =>
  `block w-full cursor-pointer overflow-hidden rounded-[calc(var(--radius-sm)-2px)] px-2 py-0.75 text-left text-ellipsis whitespace-nowrap [font:inherit] touch:py-2.5 ${o.cursor ? "bg-accent" : ""} ${o.accent ? "text-primary" : o.cursor ? "text-foreground" : "text-muted-foreground"}`

export const KICKER = "m-0 font-sans text-meta font-medium normal-nums"

export const COMPOSER_FRAME = `rounded-md ${FIELD_EDGE} bg-card/65`

export const EMPTY = "px-2.5 py-4 font-sans text-size-meta [&_p]:mx-0 [&_p]:mt-0 [&_p]:mb-1"
