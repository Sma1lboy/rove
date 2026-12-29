import { FIELD_EDGE } from "@sma1lboy/rove-ui/recipes.ts"
import { PANE_HAIRLINE, SIDE_PANEL_FRAME } from "./shell.ts"

export const ICON_BUTTON_DOT = "absolute top-0.75 right-0.75 size-1.5 rounded-full bg-primary"

export const RAIL_BAR =
  "absolute top-2 left-[calc(--spacing(2)+var(--shell-inset-left,0px))] z-7 flex items-center gap-0.5 rounded-icon rail-folded:bg-background rail-peek:bg-transparent"

const RAIL_SPACE = "[--rail-tools-width:100px] touch:[--rail-tools-width:136px]"

export const TAB_STRIP =
  "flex min-w-0 items-center gap-0.5 font-sans text-meta/body rail-folded:min-h-7 touch:rail-folded:min-h-10"

const RESIZING = "[&.is-resizing_iframe]:pointer-events-none [&:has([data-lifted])_iframe]:pointer-events-none"

export const sidePanelClass = (narrow: boolean): string =>
  `side-panel ${SIDE_PANEL_FRAME} relative row-1 flex min-h-0 min-w-0 flex-col ${RESIZING} ${narrow ? "flex-1 p-0" : "pt-2 pr-1 pb-1 pl-0"}`

export const SIDE_BODY = `grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-x-auto [--divider:5px] ${RESIZING}`

export const SIDE_COLUMN = "side-col row-1 flex min-h-0 min-w-0 flex-col"

export const sideHeadClass = (narrow: boolean): string =>
  `side-head flex min-h-6.5 min-w-0 wide:min-h-8 ${RAIL_SPACE} rail-folded:panel-expanded:in-[.side-col:first-child]:pl-[calc(var(--rail-tools-width)+var(--shell-inset-left,0px))] wide:in-[.side-col:last-of-type]:pr-[var(--shell-inset-right,0px)] items-center gap-0.5 pb-2 font-sans text-meta normal-nums ${narrow ? "px-2 pt-0" : "narrow:px-2 narrow:pt-0"}`

export const PANEL_GUTTER = "px-2"
export const COLUMN_TITLE = `min-w-0 flex-1 truncate ${PANEL_GUTTER} text-foreground narrow:px-0`

export const HEAD_SLOT = "peer hidden min-w-0 flex-1 items-center gap-0.5 not-empty:flex"
export const HEAD_BUTTONS = "contents peer-has-[[data-diff-search]]:hidden"

export const PTABS_BOX = "flex min-w-0 flex-1 items-center gap-0.5"

export const PTABS = "scrollbar-none flex min-w-0 gap-0.5 overflow-x-auto"

export const ptabClass = (o: { active: boolean; compact: boolean; dragging: boolean }): string =>
  `group/ptab relative flex min-w-12 max-w-40 items-center rounded-control touch:select-none touch:touch-callout-none data-lifted:z-1 data-lifted:bg-background data-lifted:bg-linear-to-r data-lifted:from-primary-soft data-lifted:to-primary-soft data-lifted:transition-none hover:text-foreground ${o.dragging ? "transition-transform duration-120 ease-out motion-reduce:transition-none" : ""} ${o.active ? "is-active text-foreground" : "text-muted-foreground"} ${o.compact && !o.active ? "max-w-24 flex-none" : "flex-initial"}`

export const ptabMainClass = (active: boolean): string =>
  `flex min-w-0 cursor-pointer items-center gap-1 border-none bg-transparent py-1 pl-2 text-inherit [font:inherit] ${active ? "pr-0.5" : "pr-2"}`

export const PTAB_LABEL = "truncate"

export const ptabCloseClass = (active: boolean): string =>
  `touch:relative grid size-4 flex-none cursor-pointer place-items-center rounded-icon border-none p-0 font-mono text-title leading-none text-subtle-foreground hover:bg-accent hover:text-foreground touch:after:absolute touch:after:-inset-1.5 touch:after:-left-1 touch:after:content-[''] ${active ? "mr-0.5 bg-transparent" : "absolute top-1/2 right-0.5 -translate-y-1/2 bg-background opacity-0 group-data-lifted/ptab:invisible group-hover/ptab:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"}`

export const TAB_STRIP_RIGHT = "ml-auto flex min-w-0 items-center gap-0.5"
export const PANEL_LAUNCH = "flex gap-0.5"

export const SIDE_DIVIDER = `relative row-1 cursor-col-resize touch-none ${PANE_HAIRLINE.dividerBefore} after:absolute after:inset-x-[-3px] after:inset-y-0 after:content-['']`

export const SIDE_VIEW = "side-view flex min-h-0 min-w-0 flex-1 flex-col [&[hidden]]:hidden"

export const SIDE_EMPTY =
  "m-auto flex max-w-[44ch] flex-col items-center gap-2 p-4 text-center font-sans text-meta leading-[1.5] text-subtle-foreground normal-nums"

export const SIDE_EMPTY_LIST = "flex w-[36ch] max-w-full flex-col text-left text-foreground"

export const BROWSER = "flex min-h-0 flex-1 flex-col gap-2"
const BAR = "flex items-center gap-0.5 [&_svg]:flex-none"
export const BROWSER_BAR = `${BAR} @container/browser flex-nowrap`
export const BROWSER_BAR_FAR = `${BAR} flex-nowrap [&_input]:min-w-[148px]`
export const BROWSER_TOOLS =
  "[form+&]:mt-auto flex flex-none items-center justify-between gap-2 border-t-hairline border-border px-2 pt-1 pb-[max(--spacing(1),env(safe-area-inset-bottom))] keyboard:hidden"
export const BROWSER_URL = `mx-0.5 min-w-0 narrow:min-h-11 narrow:px-3 narrow:text-display flex-1 self-stretch text-ellipsis rounded-[min(var(--radius-control)_+_4px,var(--radius-overlay))] @max-[419px]/browser:px-2 ${FIELD_EDGE} bg-secondary px-3 py-1 text-foreground [font-size:var(--fs-meta)] focus:outline-none aria-invalid:text-muted-foreground`
export const BROWSER_MACHINE =
  "ml-1 min-w-3 max-w-[16ch] narrow:max-w-[10ch] shrink truncate font-sans text-meta text-muted-foreground"
export const BROWSER_FRAME =
  "min-w-0 flex-1 rounded-sm border-none bg-card [color-scheme:inherit] transition-opacity duration-150 motion-reduce:transition-none"
export const ARTIFACT_FRAME =
  "min-h-0 min-w-0 w-full flex-1 border-none bg-card [color-scheme:inherit] transition-opacity duration-150 motion-reduce:transition-none"
export const ARTIFACT_NOTE =
  "m-0 line-clamp-3 flex-none px-3 py-1 font-sans text-meta [overflow-wrap:anywhere] text-subtle-foreground"
export const BROWSER_STAGE =
  "relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-sm bg-card [color-scheme:inherit]"
export const BROWSER_PROGRESS_TRACK =
  "pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden transition-opacity duration-150 motion-reduce:transition-none"
export const BROWSER_PROGRESS_BAR =
  "h-full w-2/5 origin-left rounded-full bg-primary motion-safe:animate-browser-load motion-reduce:w-full motion-reduce:opacity-60"
export const BROWSER_OWNER =
  "mx-1 flex flex-none [&_[data-tip]:has(+[data-tip])]:before:mr-1.5 [&_[data-tip]:has(+[data-tip])]:before:inline-block [&_[data-tip]:has(+[data-tip])]:before:size-1.5 [&_[data-tip]:has(+[data-tip])]:before:rounded-full [&_[data-tip]:has(+[data-tip])]:before:bg-current [&_[data-tip]:has(+[data-tip])]:before:align-[0.5px] [&_[data-tip]:has(+[data-tip])]:before:opacity-45 [&_[data-tip]:has(+[data-tip])]:before:content-[''] [&_[data-tip]:has(+[data-tip])]:before:transition-opacity [&_[data-tip]:has(+[data-tip])]:before:duration-150 motion-reduce:[&_[data-tip]:has(+[data-tip])]:before:transition-none [&[data-browser-owner=agent]_[data-checked]]:text-primary [&[data-browser-owner=agent]_[data-checked]]:before:opacity-100 [&[data-browser-owner=agent]_[data-visible]]:bg-primary-soft [&[data-browser-owner=agent]_[data-visible]]:shadow-none"
export const BROWSER_TOOLS_WIDE = "contents @max-[559px]/browser:hidden"
export const BROWSER_TOOLS_MID = "contents @max-[419px]/browser:hidden"
export const BROWSER_MORE = "hidden @max-[559px]/browser:contents"
export const PANEL_BANNER =
  "border-hairline border-border flex flex-wrap items-center justify-between gap-2 rounded-item bg-secondary px-3 py-2 font-sans text-meta text-foreground"
export const BROWSER_ERROR_CARD =
  "m-auto flex max-w-[44ch] flex-col items-center gap-3 rounded-panel outline-hairline outline-border bg-panel p-5 text-center font-sans text-meta leading-[1.5] text-muted-foreground normal-nums"
export const BROWSER_ERROR_ACTIONS = "flex flex-wrap items-center justify-center gap-2"
export const ANNOTATE_LAYER =
  "absolute inset-0 size-full cursor-crosshair touch-none fill-none stroke-primary [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2.5]"
export const ANNOTATE_INPUT =
  "absolute min-w-24 rounded-xs border-hairline border-primary bg-background px-1 font-sans text-body text-primary focus:outline-none"
export const ANNOTATE_PLACE =
  "pointer-events-none absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 *:pointer-events-auto"
export const ANNOTATE_DOCK = "flex h-10 flex-none items-center justify-center"
export const ANNOTATE_NOTE =
  "max-w-full rounded-overlay border-hairline border-border bg-popover px-3 py-1.5 text-center text-body text-foreground shadow-popover"
export const ANNOTATE_BAR =
  "flex w-max items-center whitespace-nowrap gap-0.5 rounded-[max(var(--radius-overlay),var(--radius-control))] border-hairline border-border bg-popover p-1 shadow-popover [&_svg]:flex-none"
