import { EASE_COLORS } from "@sma1lboy/rove-ui/recipes.ts"

export const FIELD = "flex flex-col gap-2"

export const FIELD_LABEL = "font-sans text-meta font-normal normal-nums text-muted-foreground"

export const CHIPS_ROW = "flex flex-wrap gap-1 touch:gap-2"

export const chipClass = (active = false, dim = false): string =>
  `rounded-control border-hairline px-3 py-1 touch:min-w-11 touch:px-4 touch:py-3 font-sans text-meta font-medium not-italic normal-nums ${EASE_COLORS} active:scale-97 motion-reduce:active:scale-none ${
    active
      ? "border-primary bg-primary-soft text-foreground"
      : `border-border hover:bg-accent ${dim ? "text-subtle-foreground" : "text-muted-foreground"}`
  }`
