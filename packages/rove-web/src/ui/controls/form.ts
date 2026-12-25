export const FIELD = "flex flex-col gap-1.5"

export const FIELD_LABEL = "font-sans text-meta font-normal normal-nums text-muted-foreground"

export const CHIPS_ROW = "flex flex-wrap gap-1.5 touch:gap-2"

export const chipClass = (active = false, dim = false): string =>
  `inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-sm border-hairline px-2.5 py-1 touch:min-h-11 touch:px-3 touch:py-2 disabled:pointer-events-none disabled:opacity-50 font-sans text-meta font-normal not-italic normal-nums ${
    active
      ? "border-primary bg-primary-soft text-foreground"
      : `border-border hover:bg-accent ${dim ? "text-subtle-foreground" : "text-muted-foreground"}`
  }`
