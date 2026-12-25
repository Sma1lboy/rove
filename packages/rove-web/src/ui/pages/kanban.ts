const META = "text-meta leading-[inherit]"
const MONO_META = "text-meta"

export const KB_BOARD = "grid min-h-0 flex-1 grid-cols-4 items-start gap-3"
export const KB_SINGLE = "flex min-h-0 flex-1 flex-col gap-2"
export const KB_STRIP = "-mx-1 flex flex-none gap-0.5 overflow-x-auto px-1 scrollbar-none"
export const kbStripTabClass = (active: boolean): string =>
  `flex items-center gap-2 flex-none whitespace-nowrap rounded-control px-3 py-1 font-sans text-meta font-medium touch:min-h-10 ${active ? "bg-panel text-foreground" : "text-muted-foreground hover:bg-accent"}`

const LANE_TONE = { in_progress: "bg-primary", parked: "bg-warning", done: "bg-success" } as const
export const kbLaneClass = (single: boolean): string =>
  `flex max-h-full min-h-0 flex-col rounded-panel bg-secondary/50 p-2 ${single ? "self-stretch" : ""}`
export const KB_LANE_HEAD = "m-0 mb-2 flex items-center gap-2 pt-0.5 font-sans text-meta font-semibold text-foreground"
export const kbLaneDotClass = (key: string): string =>
  `size-2 flex-none rounded-full ${LANE_TONE[key as keyof typeof LANE_TONE] ?? "bg-subtle-foreground"}`
export const KB_LANE_COUNT = "font-normal text-subtle-foreground"
export const KB_LANE_ATTENTION = "ml-auto font-normal text-warning"
export const KB_CARDS = "flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto"
export const KB_CARDS_NOTE = `m-0 ${MONO_META}`

export const kbCardClass = (o: { readonly selected: boolean; readonly attention: boolean }): string =>
  `flex flex-none cursor-pointer flex-col gap-2 rounded-[max(var(--radius-item),calc(var(--radius-panel)-8px))] border-hairline bg-panel px-3 py-2 ${o.selected ? "border-primary" : o.attention ? "border-warning" : "border-border/60 hover:border-border"}`
export const KB_CARD_HEAD = "flex items-start justify-between gap-2"
export const kbCardTitleClass = (done: boolean): string =>
  `min-w-0 font-sans text-body font-medium leading-snug wrap-anywhere ${done ? "text-muted-foreground" : "text-foreground"}`
export const KB_CARD_ID = "flex-none pt-px font-sans text-meta tabular-nums text-subtle-foreground"
export const KB_CARD_BODY = `line-clamp-2 whitespace-pre-wrap wrap-anywhere text-muted-foreground ${META}`
export const KB_CARD_FOOT =
  "flex flex-wrap items-center justify-between gap-x-2 gap-y-1 whitespace-nowrap pt-0.5 font-sans text-meta text-subtle-foreground"
export const KB_CARD_BADGE = "rounded-full bg-secondary px-2 py-px font-sans text-meta"

export const KB_DRAWER_HEAD = "m-0 flex flex-wrap items-baseline gap-x-4"
export const KB_LABEL = "flex items-baseline gap-2 touch:flex-col touch:items-start touch:gap-0.5"
export const KB_HINT = "tracking-[0] normal-case"
export const KB_BODY = "min-h-40 font-mono touch:max-h-none w-narrow:max-h-none keyboard:max-h-(--field-max)!"
export const KB_LEGEND = META
export const KB_SECTION = "flex flex-col gap-1 [&_p]:m-0"
export const KB_EVENT = `flex gap-2 ${MONO_META}`
export const KB_AGE = "min-w-[4ch] text-right"
export const KB_GROUP = "rounded-item focus:outline-1 focus:outline-offset-1 focus:outline-primary"
