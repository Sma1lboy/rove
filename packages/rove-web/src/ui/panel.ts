import { PANE_HAIRLINE, SIDE_PANEL_FRAME } from "./shell.ts"

export const iconButton = (o: { tool?: boolean; small?: boolean; on?: boolean } = {}): string =>
  `relative grid cursor-pointer place-items-center rounded-sm border-none p-0 transition-[color,background-color,scale] duration-120 ease-out active:scale-92 motion-reduce:transition-none motion-reduce:active:scale-none disabled:cursor-default disabled:opacity-35 touch:after:absolute touch:after:-inset-x-px touch:after:-top-2 touch:after:-bottom-1.25 touch:after:content-[''] touch:first:after:-left-2 ${o.tool ? "size-5.5 flex-none" : "size-6.5"} ${o.tool || o.small ? "[&_svg]:size-3.5" : "[&_svg]:size-4"} ${o.on ? "bg-accent-soft text-accent" : "bg-transparent text-subtle enabled:hover:bg-hover enabled:hover:text-ink"}`

export const ICON_BUTTON_DOT = "absolute top-0.75 right-0.75 size-1.5 rounded-full bg-accent"

export const RAIL_BAR =
  "absolute top-2 left-[calc(--spacing(2)+var(--shell-inset-left,0px))] z-7 flex items-center gap-0.5"

export const TAB_STRIP =
  "flex min-w-0 items-center gap-0.5 font-mono text-meta/body transition-padding-left duration-220 ease-snap motion-reduce:transition-none rail-folded:min-h-6.5 rail-folded:pl-[calc(--spacing(23)+var(--shell-inset-left,0px))]"

const RESIZING = "[&.is-resizing_iframe]:pointer-events-none"

export const sidePanelClass = (narrow: boolean): string =>
  `side-panel ${SIDE_PANEL_FRAME} relative row-1 flex min-h-0 min-w-0 flex-col ${RESIZING} ${narrow ? "flex-1 p-0" : "pt-2 pr-1 pb-1 pl-0"}`

export const SIDE_BODY = `grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] [--divider:5px] ${RESIZING}`

export const SIDE_COLUMN = "side-col row-1 flex min-h-0 min-w-0 flex-col"

export const sideHeadClass = (narrow: boolean): string =>
  `side-head flex min-h-6.5 min-w-0 wide:min-h-8 rail-folded:panel-expanded:in-[.side-col:first-child]:pl-[calc(--spacing(23)+var(--shell-inset-left,0px))] wide:in-[.side-col:last-of-type]:pr-[var(--shell-inset-right,0px)] items-center gap-0.5 pb-1.5 font-mono text-meta normal-nums ${narrow ? "px-2 pt-0" : "narrow:px-2 narrow:pt-0"}`

export const PANEL_GUTTER = "px-2"
export const COLUMN_TITLE = `min-w-0 flex-1 truncate ${PANEL_GUTTER} text-ink`

export const PTABS_BOX = "flex min-w-0 flex-1 items-center gap-0.5"

export const PTABS = "scrollbar-none flex min-w-0 gap-0.5 overflow-x-auto"

export const ptabClass = (o: { active: boolean; compact: boolean }): string =>
  `group/ptab relative flex min-w-12 max-w-40 items-center hover:text-ink ${o.active ? "is-active text-ink" : "text-muted"} ${o.compact && !o.active ? "max-w-24 flex-none" : "flex-initial"}`

export const ptabMainClass = (active: boolean): string =>
  `flex min-w-0 cursor-pointer items-center gap-1.5 border-none bg-transparent py-1 pl-1.5 text-inherit [font:inherit] ${active ? "pr-0.5" : "pr-1.5"}`

export const PTAB_LABEL = "truncate"

export const ptabCloseClass = (active: boolean): string =>
  `touch:relative grid size-4 flex-none cursor-pointer place-items-center rounded-xs border-none p-0 font-mono text-title leading-none text-subtle hover:bg-hover hover:text-ink touch:after:absolute touch:after:-inset-1.5 touch:after:-left-1 touch:after:content-[''] ${active ? "mr-0.5 bg-transparent" : "absolute top-1/2 right-0.5 -translate-y-1/2 bg-paper opacity-0 group-hover/ptab:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"}`

export const TAB_STRIP_RIGHT = "ml-auto flex min-w-0 items-center gap-1.5"
export const PANEL_LAUNCH = "flex gap-0.5"

export const SIDE_DIVIDER = `relative row-1 cursor-col-resize touch-none ${PANE_HAIRLINE.dividerBefore} after:absolute after:inset-x-[-3px] after:inset-y-0 after:content-['']`

export const SIDE_VIEW = "side-view flex min-h-0 min-w-0 flex-1 flex-col [&[hidden]]:hidden"

export const SIDE_EMPTY =
  "m-auto flex max-w-[44ch] flex-col items-center gap-2.5 p-4 text-center font-mono text-meta leading-[1.5] text-subtle normal-nums"

export const SIDE_EMPTY_LIST = "flex w-[36ch] max-w-full flex-col text-left text-ink"

export const BROWSER = "flex min-h-0 flex-1 flex-col gap-1.5"
export const BROWSER_BAR = "flex items-center gap-0.5 [&_svg]:flex-none"
export const BROWSER_URL =
  "mx-0.5 min-w-0 flex-1 self-stretch rounded-sm border-none bg-inset px-2 py-1 text-ink [font-size:var(--fs-meta)] focus:bg-hover focus:outline-none aria-invalid:text-muted"
export const BROWSER_FRAME = "min-w-0 flex-1 rounded-sm border-none bg-paper"
export const BROWSER_STAGE = "relative flex min-h-0 min-w-0 flex-1"
export const ANNOTATE_LAYER =
  "absolute inset-0 size-full cursor-crosshair touch-none fill-none stroke-accent [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2.5]"
export const ANNOTATE_INPUT =
  "absolute min-w-24 rounded-xs border-hairline border-accent bg-paper px-1 font-mono text-body text-accent focus:outline-none"
export const ANNOTATE_BAR =
  "absolute bottom-3 left-1/2 flex w-max -translate-x-1/2 items-center whitespace-nowrap gap-0.5 rounded-md border-hairline border-line bg-float p-1 shadow-popover [&_svg]:flex-none"
