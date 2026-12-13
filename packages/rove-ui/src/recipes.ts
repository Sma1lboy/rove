export const EASE_COLORS =
  "transition-[color,background-color,border-color,scale] duration-120 ease-out motion-reduce:transition-none"

export const iconButton = (o: { tool?: boolean; small?: boolean; on?: boolean } = {}): string =>
  `relative grid cursor-pointer place-items-center rounded-sm border-none p-0 transition-[color,background-color,scale] duration-120 ease-out active:scale-92 motion-reduce:transition-none motion-reduce:active:scale-none disabled:cursor-default disabled:opacity-35 size-7 flex-none touch:size-10 ${o.tool || o.small ? "[&_svg]:size-3.5" : "[&_svg]:size-4"} ${o.on ? "bg-accent-soft text-accent" : "bg-transparent text-subtle enabled:hover:bg-hover enabled:hover:text-ink"}`

export const TOOLBAR_HEIGHT = "min-h-8 touch:min-h-10 narrow:min-h-10"
