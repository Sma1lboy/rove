import { GROW } from "./grow.ts"

export const FIELD = "flex flex-col gap-1.5"

export const FIELD_LABEL = "font-sans text-meta font-normal normal-nums text-muted"

export const TEXTAREA = `${GROW} min-h-24 leading-[1.45]`

export const CHIPS_ROW = "flex flex-wrap gap-1.5"

export const chipClass = (active = false, dim = false): string =>
  `rounded-sm border-hairline px-2.5 py-1 font-mono text-meta font-normal not-italic normal-nums ${
    active
      ? "border-accent bg-accent-soft text-ink"
      : `border-line hover:bg-hover ${dim ? "text-subtle" : "text-muted"}`
  }`

export const CHOICES = "m-0 list-none p-0"
