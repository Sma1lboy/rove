import { FIELD_EDGE } from "@sma1lboy/rove-ui/recipes.ts"

export const ICON_BUTTON_DOT = "absolute top-0.75 right-0.75 size-1.5 rounded-full bg-primary"

export const RAIL_BAR =
  "absolute top-2 left-[calc(--spacing(2)+var(--shell-inset-left,0px))] z-7 flex items-center gap-0.5 rounded-icon rail-folded:bg-background rail-peek:bg-transparent"

export const TAB_STRIP =
  "flex min-w-0 items-center gap-0.5 font-sans text-meta/body rail-folded:min-h-7 touch:rail-folded:min-h-10"

export const SIDE_PANEL = "side-panel relative row-1 flex min-h-0 min-w-0 flex-1 flex-col p-0"

export const SIDE_BODY = "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-x-auto"

export const SIDE_COLUMN = "side-col row-1 flex min-h-0 min-w-0 flex-col"

export const SIDE_HEAD =
  "side-head flex min-h-6.5 min-w-0 items-center gap-0.5 px-2 pt-0 pb-2 font-sans text-meta normal-nums"

export const PANEL_GUTTER = "px-2"
export const COLUMN_TITLE = `min-w-0 flex-1 truncate ${PANEL_GUTTER} text-foreground narrow:px-0`

export const HEAD_SLOT = "peer hidden min-w-0 flex-1 items-center gap-0.5 not-empty:flex"
export const HEAD_BUTTONS = "contents peer-has-[[data-diff-search]]:hidden"

export const SIDE_VIEW = "side-view flex min-h-0 min-w-0 flex-1 flex-col [&[hidden]]:hidden"

export const SIDE_EMPTY =
  "m-auto flex max-w-[44ch] flex-col items-center gap-2 p-4 text-center font-sans text-meta leading-[1.5] text-subtle-foreground normal-nums"

export const SIDE_EMPTY_LIST = "flex w-[36ch] max-w-full flex-col text-left text-foreground"

export const BROWSER = "flex min-h-0 flex-1 flex-col gap-2"
const BAR = "flex items-center gap-0.5 [&_svg]:flex-none"
export const BROWSER_BAR = `${BAR} @container/browser flex-nowrap`
export const BROWSER_BAR_FAR = `${BAR} flex-nowrap [&_input]:min-w-[148px]`
export const PHONE_ADDRESS =
  "peer hidden min-w-0 flex-1 not-empty:flex [&>form]:relative [&>form]:min-w-0 [&>form]:flex-1"
export const PHONE_ADDRESS_NAME =
  "min-w-0 flex-1 truncate font-sans text-body font-medium text-foreground peer-not-empty:hidden"
export const BROWSER_URL_EDIT = "pr-11!"
export const ADDRESS_CLEAR =
  "absolute inset-y-0 right-0 grid w-11 cursor-pointer place-items-center border-none bg-transparent p-0 text-background motion-safe:animate-fade-in"
export const ADDRESS_CLEAR_DISC = "grid size-4.5 place-items-center rounded-full bg-muted-foreground"
export const BROWSER_TOOLS =
  "first:mt-auto [form+&]:mt-auto flex flex-none items-center justify-between gap-2 border-t-hairline border-border px-2 pt-1 keyboard:hidden"
export const BROWSER_URL = `mx-0.5 min-w-0 narrow:min-h-11 narrow:px-3 narrow:text-display flex-1 self-stretch text-ellipsis rounded-[min(var(--radius-control)_+_4px,var(--radius-overlay))] @max-[419px]/browser:px-2 ${FIELD_EDGE} bg-secondary px-3 py-1 text-foreground [font-size:var(--fs-meta)] focus:outline-none aria-invalid:text-muted-foreground`
export const BROWSER_MACHINE =
  "ml-1 min-w-3 max-w-[16ch] narrow:max-w-[10ch] shrink truncate font-sans text-meta text-muted-foreground"
export const BROWSER_FRAME =
  "min-w-0 flex-1 rounded-sm border-none bg-card [color-scheme:inherit] transition-opacity duration-150 motion-reduce:transition-none in-data-shooting:pointer-events-none in-data-shooting:rounded-none"
export const ARTIFACT_FRAME =
  "min-h-0 min-w-0 w-full flex-1 border-none bg-card [color-scheme:inherit] transition-opacity duration-150 motion-reduce:transition-none in-data-shooting:pointer-events-none"
export const ARTIFACT_NOTE =
  "m-0 line-clamp-3 flex-none px-3 py-1 font-sans text-meta [overflow-wrap:anywhere] text-subtle-foreground"
export const BROWSER_STAGE =
  "relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-sm bg-card [color-scheme:inherit] data-shooting:rounded-none"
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
export const CAPTURE_VIDEO = "pointer-events-none fixed top-0 left-0 size-px opacity-0"
export const CAPTURE_BEACON = "pointer-events-none fixed top-0 left-0 z-50 size-4"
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
