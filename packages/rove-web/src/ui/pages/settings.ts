import { chipTint } from "@sma1lboy/rove-ui/chip.tsx"
import { OVERLAY_BASE } from "@sma1lboy/rove-ui/dialog-recipes.ts"

export const PHONE_TOP_COVER =
  "w-narrow:before:pointer-events-none w-narrow:before:absolute w-narrow:before:inset-x-0 w-narrow:before:top-[calc(0px_-_min(env(safe-area-inset-top),var(--vvt,0px)))] w-narrow:before:h-[env(safe-area-inset-top)] w-narrow:before:bg-background w-narrow:before:content-['']"
export const SETTINGS_OVERLAY = `${OVERLAY_BASE} w-narrow:top-(--vvt,0px) w-narrow:bottom-auto w-narrow:h-(--vvh,100dvh) w-narrow:pt-0 ${PHONE_TOP_COVER}`
export const SETTINGS_DIALOG =
  "dialog relative m-0 flex h-[min(640px,80vh)] w-[min(880px,calc(100vw-32px))] overflow-hidden rounded-overlay border-hairline border-border not-w-narrow:bg-popover text-inherit shadow-dialog focus:outline-none motion-safe:animate-rise-in [.is-leaving_&]:animate-sink-out w-narrow:motion-safe:animate-push-in w-narrow:[.is-leaving_&]:animate-push-out w-narrow:bg-background w-narrow:h-(--vvh,100dvh) w-narrow:w-screen w-narrow:flex-col w-narrow:rounded-none w-narrow:border-0 w-narrow:pt-0 w-narrow:translate-x-[var(--back-x,0px)] w-narrow:px-0 w-narrow:pb-0 short:h-[calc(100dvh-24px)]"
export const SETTINGS_CLOSE =
  "absolute top-6 right-6 z-1 grid size-7 place-items-center rounded-icon text-display leading-none text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground touch:size-10"
export const settingsPageClass = (swiping: boolean): string =>
  `flex min-h-0 min-w-0 flex-1 flex-col w-narrow:motion-safe:animate-push-in ${
    swiping
      ? "absolute inset-0 z-1 translate-x-(--back-x) not-w-narrow:bg-popover [padding:inherit] shadow-dialog w-narrow:bg-background"
      : ""
  }`

export const SETTINGS_NAV =
  "flex w-56 flex-none flex-col gap-5 overflow-y-auto scrollbar-none [border-right:var(--hairline)_solid_var(--line)] px-2 py-4"
export const SETTINGS_RAIL_HEAD = "ml-auto flex w-(--rail-open-w) flex-none px-2 pt-2 pb-2"
export const SETTINGS_RAIL_NAV =
  "ml-auto flex min-h-0 w-(--rail-open-w) flex-1 flex-col gap-5 overflow-y-auto scrollbar-none px-2 pt-1 pb-4"
export const SETTINGS_RAIL_BACK =
  "flex min-h-(--rail-row) w-full items-center gap-2 rounded-item px-2 text-left font-sans text-body font-medium text-foreground hover:bg-accent focus-visible:outline-1 focus-visible:outline-ring"
export const SETTINGS_PAGE_PANE = "flex min-h-0 flex-1 flex-col overflow-hidden"
export const SETTINGS_NAV_TITLE = "m-0 px-2 pb-0.5 font-sans text-title font-semibold normal-nums text-foreground"
export const SETTINGS_NAV_TOP = "flex flex-col gap-2"
export const SETTINGS_RESULTS = "-mx-2 flex flex-col gap-0.5"
export const settingsResultClass = (selected: boolean): string =>
  `flex w-full flex-col gap-0.5 rounded-item px-2 py-2 text-left transition-none focus-visible:outline-1 focus-visible:outline-offset-[-1px] focus-visible:outline-ring ${selected ? "bg-selected" : "hover:bg-accent"}`
export const SETTINGS_RESULT_HEAD = "flex w-full min-w-0 items-baseline justify-between gap-3"
export const SETTINGS_RESULT_PATH = "flex-none whitespace-nowrap font-mono text-meta text-subtle-foreground"
export const SETTINGS_NAV_GROUP = "flex flex-col gap-0.5"
export const SETTINGS_NAV_LABEL = "m-0 px-2 pb-1 font-sans text-meta font-normal text-subtle-foreground"
export const SETTINGS_CARD = "flex flex-col gap-0.5"
export const settingsNavItemClass = (active: boolean): string =>
  `flex min-h-(--rail-row) items-center gap-2 rounded-item px-2 py-0.5 text-left font-sans text-body text-foreground touch:min-h-10 ${active ? "bg-selected" : "hover:bg-accent"}`
export const SETTINGS_NAV_CHEVRON = "ml-auto block text-subtle-foreground"
export const SETTINGS_NAV_ICON = "block text-muted-foreground"
export const SETTINGS_USAGE_CARD = "rounded-panel outline-hairline outline-border bg-panel px-4 py-1 empty:hidden"

export const SETTINGS_SCROLL = "min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-none"
const COLUMN = "flex w-full max-w-[760px] flex-col gap-7 px-10 pb-10"
export const SETTINGS_COLUMN = `${COLUMN} pt-7 rail-folded:mx-auto rail-folded:pt-11`
export const SETTINGS_DIALOG_COLUMN = `${COLUMN} pt-4`
export const SETTINGS_HEAD = "flex flex-col gap-1 pr-8"
export const SETTINGS_TITLE = "m-0 font-sans text-display font-semibold normal-nums text-foreground"
export const SETTINGS_DESC = "m-0 text-body text-muted-foreground w-narrow:-mt-4 w-narrow:text-meta"
export const SETTINGS_BODY = "flex flex-col gap-7 w-narrow:gap-5"

export const SETTINGS_SAMPLE_ROWS = "flex min-w-0 flex-wrap gap-x-4 text-meta"
export const SETTINGS_SAMPLE_ROW = "inline-flex min-h-6.5 min-w-0 items-center gap-2"

export const SETTINGS_OPEN_ROW = "flex min-h-13 w-full items-center gap-3 py-2 text-left active:bg-accent"
export const SETTINGS_TEXT_STACK = "flex min-w-0 flex-1 flex-col gap-0.5"
export const SETTINGS_ADD_ROW =
  "flex min-h-11 w-full items-center py-2 text-left font-sans text-title text-primary active:bg-accent"

export const FEEDBACK_FOOTNOTE = "w-narrow:order-last"
export const FEEDBACK_BAR =
  "flex flex-wrap items-center justify-between gap-2 w-narrow:flex-col w-narrow:items-stretch w-narrow:[&>fieldset]:self-start"

export const SETTINGS_STATUS = "m-0 py-3 text-body text-muted-foreground"

export const SETTINGS_FONT_SAMPLE_MONO = "min-w-0 truncate font-mono text-meta text-foreground"
export const SETTINGS_FONT_SAMPLE_UI = "min-w-0 truncate font-sans text-body text-foreground"
export const SETTINGS_ACTIONS =
  "flex flex-wrap items-center justify-end gap-2 [&>button:not([role])]:min-h-8 touch:[&>button:not([role])]:min-h-11"

export const SETTINGS_PANEL =
  "border-hairline border-border flex items-center gap-2 rounded-item bg-secondary px-3 py-2 text-meta narrow:min-h-11 narrow:py-0"
export const SETTINGS_PANEL_QUIT = "ml-auto narrow:min-h-11"

export const ENG_LIST =
  "grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-3 rounded-panel outline-hairline outline-border bg-panel px-4"
export const engItemClass = (dragging: boolean, lifted: boolean): string =>
  `group/item col-span-full grid grid-cols-subgrid border-b-hairline border-b-border/60 last:border-b-0 ${dragging ? "transition-transform duration-120 ease-out motion-reduce:transition-none" : ""} ${lifted ? "relative z-1" : ""}`
export const ENG_ROW = "group/eng relative col-span-full grid grid-cols-subgrid items-center py-2"
const FOCUS = "focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
export const ENG_SUMMARY = `flex min-w-0 items-center gap-3 rounded-item py-2 text-left after:absolute after:inset-y-1 after:-inset-x-2.5 after:rounded-item after:content-[''] group-hover/eng:after:bg-accent group-data-lifted/item:after:bg-primary-soft ${FOCUS}`
export const ENG_GRIP =
  "absolute top-1/2 -left-3.5 z-1 -translate-y-1/2 cursor-grab text-subtle-foreground opacity-0 group-hover/eng:opacity-100 group-data-lifted/item:opacity-100 touch:hidden"
export const ENG_ABOVE = "relative z-1 flex justify-center"
export const engChevronClass = (open: boolean): string => (open ? "text-muted-foreground" : "text-subtle-foreground")
export const ENG_TITLE = "flex min-w-0 flex-col gap-0.5"
export const engNameClass = (off: boolean): string =>
  `truncate text-body leading-[inherit] font-medium ${off ? "text-muted-foreground" : "text-foreground"}`
export const ENG_SUB = "ml-2 text-meta leading-[inherit] font-normal text-subtle-foreground"

export type EngTone = "ready" | "attention" | "error" | "absent"
const DOT: Record<EngTone, string> = {
  ready: "bg-success",
  attention: "bg-warning",
  error: "bg-destructive",
  absent: "bg-subtle-foreground",
}
export const engStatusClass = (tone: EngTone): string =>
  `inline-flex items-center gap-1 text-meta leading-[inherit] ${tone === "error" ? "text-destructive" : "text-muted-foreground"}`
export const engDotClass = (tone: EngTone): string => `size-1.75 flex-none rounded-full ${DOT[tone]}`

export const ENG_PILL = `rounded-full px-3 py-0.5 font-sans text-meta font-medium normal-nums capitalize ${chipTint("primary")}`
export const ENG_MAKE_DEFAULT =
  "rounded-full bg-control px-3 py-0.5 text-meta leading-[inherit] font-medium whitespace-nowrap text-foreground opacity-0 transition-[opacity,background-color] duration-120 ease-[ease] group-hover/eng:opacity-100 group-focus/eng:opacity-100 group-has-focus/eng:opacity-100 hover:bg-selected motion-reduce:transition-none touch:opacity-100"

export const ENG_PHONE_ROW = "relative flex min-h-13 items-center gap-3 px-4 py-2 [--rule-x:--spacing(14)]"
export const engPhoneInstallClass = (under: boolean): string =>
  `relative z-1 flex flex-none items-center gap-2 ${under ? "order-last basis-full flex-wrap pl-10" : ""}`
export const ENG_PHONE_OPEN =
  "flex min-w-0 flex-1 items-center gap-3 text-left after:absolute after:inset-0 after:content-[''] active:after:bg-accent focus-visible:outline-none focus-visible:after:bg-accent"
export const ENG_PHONE_NAME = "truncate font-sans text-title text-foreground"
export const ENG_PHONE_TRAIL = "relative z-1 flex flex-none items-center"
export const ENG_PHONE_DEFAULT = "text-primary capitalize"
export const ENG_SHEET_FACTS = "px-2 pt-1 pb-3"

export const ENG_DETAIL_AREA = "mr-1 mb-3 ml-10 flex flex-col gap-2 py-1"
export const engCollapseClass = (open: boolean): string =>
  `col-span-full grid transition-[grid-template-rows,opacity] duration-180 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`
export const ENG_COLLAPSE_INNER = "min-h-0 overflow-hidden"
export const ENG_ABSENT_HEAD =
  "flex w-full items-center gap-2 rounded-item py-2 text-left text-meta text-subtle-foreground touch:min-h-11 touch:px-3"
export const ENG_ABSENT_ROW = "flex min-w-0 items-center gap-3 py-2"
export const ENG_ABSENT_COMMAND = "truncate font-mono text-meta text-subtle-foreground"
export const ENG_FACTS_RULED =
  "m-0 grid grid-cols-[max-content_minmax(0,1fr)] text-meta leading-[1.5] *:border-t-hairline *:border-t-border *:py-2 [&>dt]:pr-4 [&>:nth-child(-n+2)]:border-t-0 [&>:nth-child(-n+2)]:pt-0"
export const ENG_FACT_PATH = "font-mono"
export const ENG_FACT_COMMAND = "flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1"
export const ENG_ALL = "flex px-4"
export const ENG_QUIET = "text-muted-foreground hover:text-foreground"
export const ENG_ACTIONS = "flex items-center gap-2"
export const ENG_COMMAND_FORM = "flex min-w-0 flex-1 items-center gap-2"
export const ENG_ACTION_END = "ml-auto"
export const ENG_RENAME_INPUT = "flex-1 px-3 py-1"

export const LINE_ROW = "flex items-center gap-3 py-2"
export const LINE_MAIN = "flex min-w-0 flex-1 flex-col gap-0.5"

export const THEME_GRID = "grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2"
export const THEME_BROWSE_PHONE = "flex min-h-11 w-full items-center gap-3 text-left"
export const THEME_GROUP_LABEL = "m-0 pb-2 text-meta font-medium text-muted-foreground"
export const themeCardClass = (active: boolean): string =>
  active ? "border-primary bg-primary-soft" : "border-transparent hover:bg-accent"
export const THEME_SWATCH = "flex h-9 overflow-hidden rounded-xs border-hairline"
export const THEME_SWATCH_RAIL = "flex w-2/5 flex-col gap-1 p-1"
export const THEME_SWATCH_PANE = "flex min-w-0 flex-1 flex-col gap-1 p-1"
export const THEME_SWATCH_BAR = "h-0.75 rounded-xs"
export const THEME_SWATCH_DOTS = "mt-auto flex gap-1"
export const THEME_SWATCH_DOT = "size-1 rounded-xs"
export const THEME_CARD_NAME = "flex min-w-0 items-baseline gap-1 font-sans text-meta"

export const BENTO = "grid grid-cols-2 gap-2 @max-[40rem]:grid-cols-1 w-narrow:grid-cols-1"
export const BENTO_SPAN = "col-span-2 @max-[40rem]:col-span-1 w-narrow:col-span-1"
export const bentoCardClass = (wide = false): string =>
  `flex min-w-0 flex-col gap-2 rounded-panel outline-hairline outline-border bg-panel p-4 ${wide ? BENTO_SPAN : ""}`
export const MACHINE_LIST =
  "m-0 flex list-none flex-col rounded-panel outline-hairline outline-border bg-panel px-4 py-0 [&>li+li]:border-t-hairline [&>li+li]:border-t-border"
export const MACHINE_HEAD = "flex items-center justify-between gap-3 pb-2 [&>h2]:pb-0"
export const MACHINE_ROW = "flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 py-2"
export const MACHINE_NAME = "w-32 flex-none truncate text-body text-foreground"
export const MACHINE_MARK = "w-36 flex-none truncate text-meta"
export const MACHINE_DETAIL = "min-w-56 flex-1 truncate text-meta text-muted-foreground"
export const TOKEN_RECENT_ROW = "grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] gap-2"

export const foldClass = (open: boolean): string =>
  `grid transition-[grid-template-rows,opacity] duration-180 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`
