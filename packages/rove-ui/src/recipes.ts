export const EASE_COLORS =
  "transition-[color,background-color,border-color,scale] duration-120 ease-out motion-reduce:transition-none"

export const CLEAR_FILL =
  "bg-transparent text-subtle-foreground enabled:hover:bg-accent enabled:hover:text-foreground"

export const iconButton = (o: { tool?: boolean; small?: boolean; on?: boolean } = {}): string =>
  `relative grid cursor-pointer place-items-center rounded-icon border-none p-0 transition-[color,background-color,scale] duration-120 ease-out active:scale-92 motion-reduce:transition-none motion-reduce:active:scale-none disabled:cursor-default disabled:opacity-35 size-7 flex-none touch:size-10 ${o.tool || o.small ? "[&_svg]:size-3.5" : "[&_svg]:size-4"} ${o.on ? "bg-primary-soft text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))]" : CLEAR_FILL}`

export const TOOLBAR_HEIGHT = "min-h-8 touch:min-h-11 narrow:min-h-11"
export const FORM_HEIGHT = "min-h-8 touch:min-h-11 w-narrow:min-h-11"

export const CONTROL_FILL =
  "border-hairline border-border bg-control hover:border-border-strong hover:bg-selected motion-reduce:transition-none"
export const FIELD_EDGE =
  "border-hairline border-border hover:not-focus-within:border-border-strong focus-within:border-ring"
export const AREA_ROUND = "rounded-[min(var(--radius-control),var(--radius-overlay))]"
export const FIELD_FRAME = `rounded-control ${FIELD_EDGE} bg-transparent text-foreground placeholder:text-subtle-foreground focus-visible:outline-none`
