const META = "text-meta leading-[inherit]"
const MONO_META = "text-meta"

export const KB_PAGE = "flex flex-col gap-3 overflow-hidden"
export const KB_TOP =
  "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 panel-closed:pr-[var(--shell-inset-right,0px)]"
export const KB_TOP_TITLE = "m-0 font-sans text-title font-semibold normal-nums"
export const KB_PROJECT = "flex min-w-0 items-baseline gap-3"
export const KB_PROJECT_NAME =
  "font-bold whitespace-nowrap text-primary touch:relative touch:after:absolute touch:after:-inset-x-2 touch:after:-inset-y-1 touch:after:content-['']"
export const KB_EMPTY = `ml-auto ${META}`
export const KB_BOARD = "grid min-h-0 flex-1 grid-cols-4 items-start gap-3"
export const KB_SINGLE = "flex min-h-0 flex-1 flex-col gap-2"
export const KB_STRIP = "-mx-1 flex flex-none gap-0.5 overflow-x-auto px-1 scrollbar-none"
export const kbStripTabClass = (active: boolean): string =>
  `flex items-center gap-2 flex-none whitespace-nowrap rounded-sm px-2 py-1 font-sans text-meta font-semibold touch:min-h-10 ${active ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-accent"}`

const LANE_TONE = { in_progress: "bg-primary", parked: "bg-warning", done: "bg-success" } as const
export const kbLaneClass = (single: boolean): string =>
  `flex max-h-full min-h-0 flex-col rounded-md bg-secondary/50 p-2 ${single ? "self-stretch" : ""}`
export const KB_LANE_HEAD = "m-0 mb-2 flex items-center gap-2 pt-0.5 font-sans text-meta font-semibold text-foreground"
export const kbLaneDotClass = (key: string): string =>
  `size-2 flex-none rounded-full ${LANE_TONE[key as keyof typeof LANE_TONE] ?? "bg-subtle-foreground"}`
export const KB_LANE_COUNT = "font-normal text-subtle-foreground"
export const KB_LANE_ATTENTION = "ml-auto font-normal text-warning"
export const KB_CARDS = "flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto"
export const KB_CARDS_NOTE = `m-0 ${MONO_META}`

export const kbCardClass = (o: { readonly selected: boolean; readonly attention: boolean }): string =>
  `flex flex-none cursor-pointer flex-col gap-1.5 rounded-md border-hairline bg-card px-3 py-2.5 ${o.selected ? "border-primary" : o.attention ? "border-warning" : "border-border hover:border-border-strong"}`
export const KB_CARD_HEAD = "flex items-start justify-between gap-2"
export const kbCardTitleClass = (done: boolean): string =>
  `min-w-0 font-sans text-body font-medium leading-snug wrap-anywhere ${done ? "text-muted-foreground" : "text-foreground"}`
export const KB_CARD_ID = "flex-none pt-px font-sans text-meta tabular-nums text-subtle-foreground"
export const KB_CARD_BODY = `line-clamp-2 whitespace-pre-wrap wrap-anywhere text-muted-foreground ${META}`
export const KB_CARD_FOOT = "flex items-center justify-between gap-2 pt-0.5 font-sans text-meta text-subtle-foreground"
export const KB_CARD_BADGE = "rounded-xs bg-secondary px-1.5 py-px font-sans text-meta"

export const KB_DRAWER = "w-[min(680px,calc(100vw-32px))]!"
export const KB_DRAWER_HEAD = "flex items-baseline gap-3.5"
export const KB_LABEL = "flex items-baseline gap-2.5"
export const KB_HINT = "tracking-[0] normal-case"
export const KB_BODY = "min-h-40 font-mono touch:max-h-none w-narrow:max-h-none"
export const KB_PLACES = "flex flex-col items-start gap-0.5"
export const kbPlaceClass = (active: boolean): string =>
  `text-left font-mono text-meta whitespace-pre-wrap normal-nums ${active ? "font-semibold text-primary" : "font-normal text-muted-foreground"}`
export const KB_LEGEND = META
export const KB_SECTION = "flex flex-col gap-1 [&_p]:m-0"
export const KB_EVENT = `flex gap-2 ${MONO_META}`
export const KB_AGE = "min-w-[4ch] text-right"
export const KB_GROUP = "rounded-sm focus:outline-1 focus:outline-offset-4 focus:outline-primary"
