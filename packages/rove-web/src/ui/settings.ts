import { OVERLAY_BASE } from "./overlay.ts"
import { FIELD_FRAME } from "./text.ts"
import { FORM_HEIGHT, TOOLBAR_HEIGHT } from "./toolbar.ts"

export const SETTINGS_OVERLAY = `${OVERLAY_BASE} w-narrow:pt-0`
export const SETTINGS_DIALOG =
  "dialog relative m-0 flex h-[min(640px,80vh)] w-[min(880px,calc(100vw-32px))] overflow-hidden rounded-md border-hairline border-border bg-popover text-inherit shadow-dialog focus:outline-none motion-safe:animate-rise-in [.is-leaving_&]:animate-sink-out w-narrow:motion-safe:animate-push-in w-narrow:[.is-leaving_&]:animate-push-out w-narrow:bg-background w-narrow:h-dvh w-narrow:w-screen w-narrow:flex-col w-narrow:rounded-none w-narrow:border-0 w-narrow:pt-[env(safe-area-inset-top)] w-narrow:translate-x-[var(--back-x,0px)] w-narrow:px-0 w-narrow:pb-[env(safe-area-inset-bottom)] short:h-[calc(100dvh-24px)]"
export const SETTINGS_CLOSE =
  "absolute top-3 right-3 z-1 grid size-7 place-items-center rounded-sm text-display leading-none text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:bg-secondary focus-visible:text-foreground touch:size-10"
export const settingsPageClass = (swiping: boolean): string =>
  `flex min-h-0 min-w-0 flex-1 flex-col w-narrow:motion-safe:animate-push-in ${
    swiping
      ? "absolute inset-0 z-1 translate-x-(--back-x) bg-popover [padding:inherit] shadow-dialog w-narrow:bg-background"
      : ""
  }`

export const SETTINGS_NAV =
  "flex w-56 flex-none flex-col gap-5 overflow-y-auto scrollbar-none [border-right:var(--hairline)_solid_var(--line)] px-2.5 py-4"
export const SETTINGS_RAIL_HEAD = "ml-auto flex w-(--rail-open-w) flex-none px-1.5 pt-2.5 pb-1.5"
export const SETTINGS_RAIL_NAV =
  "ml-auto flex min-h-0 w-(--rail-open-w) flex-1 flex-col gap-5 overflow-y-auto scrollbar-none px-1.5 pt-1 pb-4"
export const SETTINGS_RAIL_BACK =
  "flex min-h-(--rail-row) w-full items-center gap-2 rounded-sm px-2 text-left font-sans text-body font-medium text-foreground hover:bg-accent focus-visible:outline-1 focus-visible:outline-ring"
export const SETTINGS_RAIL_BACK_MARK = "size-4 flex-none text-muted-foreground"
export const SETTINGS_PAGE_PANE = "flex min-h-0 flex-1 flex-col overflow-hidden rounded-md bg-background"
export const SETTINGS_NAV_TITLE = "m-0 px-2 pb-0.5 font-sans text-title font-semibold normal-nums text-foreground"
export const SETTINGS_NAV_TOP = "flex flex-col gap-2.5"
export const SETTINGS_SEARCH_WRAP = "relative flex items-center"
export const SETTINGS_SEARCH_ICON =
  "pointer-events-none absolute left-2.5 block size-3.5 text-subtle-foreground w-narrow:left-3 w-narrow:size-4"
const SEARCH_FIELD = `${FIELD_FRAME} w-full py-1.25 pl-7.5 font-sans w-narrow:rounded-[10px] w-narrow:bg-card/65 w-narrow:py-2 w-narrow:pl-9`
export const SETTINGS_SEARCH_INPUT = `${SEARCH_FIELD} ${FORM_HEIGHT} pr-7 text-body w-narrow:pr-9`
export const TOOLBAR_SEARCH_INPUT = `${SEARCH_FIELD} ${TOOLBAR_HEIGHT} pr-2.5 text-meta narrow:text-body`
export const SETTINGS_SEARCH_CLEAR =
  "absolute right-1 grid size-5.5 place-items-center rounded-xs text-body leading-none text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring w-narrow:right-1.5 w-narrow:size-7"
export const SETTINGS_RESULTS =
  "flex flex-col border-t-hairline border-t-border [&>*]:border-b-hairline [&>*]:border-b-border"
export const settingsResultClass = (selected: boolean): string =>
  `flex w-full flex-col gap-0.5 px-2.5 py-2.5 text-left transition-none focus-visible:outline-1 focus-visible:outline-offset-[-1px] focus-visible:outline-ring ${selected ? "bg-selected" : "hover:bg-accent"}`
export const SETTINGS_RESULT_HEAD = "flex w-full min-w-0 items-baseline justify-between gap-3"
export const SETTINGS_RESULT_PATH = "flex-none whitespace-nowrap font-mono text-meta text-subtle-foreground"
export const SETTINGS_FLASH =
  "data-[setting-flash=true]:-mx-2 data-[setting-flash=true]:rounded-sm data-[setting-flash=true]:border-b-transparent data-[setting-flash=true]:bg-primary-soft data-[setting-flash=true]:px-2 w-narrow:data-[setting-flash=true]:mx-0 w-narrow:data-[setting-flash=true]:rounded-none w-narrow:data-[setting-flash=true]:px-3"
export const SETTINGS_NAV_GROUP = "flex flex-col gap-0.5"
export const SETTINGS_NAV_LABEL = "m-0 px-2 pb-1 font-mono text-meta font-normal text-subtle-foreground"
export const SETTINGS_CARD = "flex flex-col gap-0.5"
export const settingsNavItemClass = (active: boolean): string =>
  `flex min-h-(--rail-row) items-center gap-2 rounded-sm px-2 py-0.5 text-left font-sans text-body text-foreground touch:min-h-10 ${active ? "bg-selected" : "hover:bg-accent"}`
export const SETTINGS_NAV_CHEVRON = "ml-auto block text-subtle-foreground"
export const SETTINGS_NAV_ICON = "block size-4 flex-none text-muted-foreground w-narrow:size-5"
export const SETTINGS_USAGE_CARD = "rounded-[12px] bg-card px-3 py-1"

export const SETTINGS_SCROLL = "min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-none"
export const SETTINGS_COLUMN =
  "flex w-full max-w-[760px] flex-col gap-7 px-10 pt-7 pb-10 rail-folded:mx-auto rail-folded:pt-11 w-narrow:gap-4 w-narrow:px-3 w-narrow:pt-0 w-narrow:pb-10"
export const SETTINGS_HEAD = "flex flex-col gap-1 pr-8 w-narrow:pr-0"
export const SETTINGS_TITLE = "m-0 font-sans text-display font-semibold normal-nums text-foreground"
export const SETTINGS_DESC = "m-0 text-body text-muted-foreground w-narrow:px-3 w-narrow:text-meta"
export const SETTINGS_BODY = "flex flex-col gap-7 w-narrow:gap-4"

export const SETTINGS_GROUP = "flex flex-col"
export const SETTINGS_SAMPLE = "mt-1.5 flex min-w-0"
export const SETTINGS_SAMPLE_ROWS = "flex min-w-0 flex-wrap gap-x-4 text-meta"
export const SETTINGS_SAMPLE_ROW = "inline-flex min-h-6.5 min-w-0 items-center gap-2"
export const SETTINGS_GROUP_LABEL =
  "m-0 pb-1.5 font-sans text-meta font-medium normal-nums text-muted-foreground w-narrow:px-3 w-narrow:font-normal w-narrow:text-subtle-foreground"
export const SETTINGS_GROUP_HINT =
  "m-0 pb-2 text-meta text-subtle-foreground w-narrow:order-last w-narrow:px-3 w-narrow:pt-1.5 w-narrow:pb-0"
export const SETTINGS_ROWS =
  "flex flex-col border-t-hairline border-t-border [&>*]:border-b-hairline [&>*]:border-b-border [&>*:last-child]:border-b-0 w-narrow:overflow-hidden w-narrow:rounded-[12px] w-narrow:border-t-0 w-narrow:bg-card w-narrow:[&>*]:px-3"

const ROW_GRID =
  "w-narrow:grid w-narrow:grid-cols-[minmax(0,1fr)_auto] w-narrow:items-center w-narrow:gap-x-3 w-narrow:gap-y-0.5"
export const SETTINGS_ROW = `flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 w-narrow:min-h-11 ${ROW_GRID}`
export const SETTINGS_ROW_INLINE = `flex items-center justify-between gap-x-6 py-3 ${ROW_GRID}`
export const ROW_NAME =
  "w-narrow:col-start-1 w-narrow:row-start-1 w-narrow:line-clamp-2 w-narrow:has-data-full:line-clamp-none"
export const ROW_UNDER = "w-narrow:col-span-2"
export const SETTINGS_ROW_STACK = "flex flex-col gap-3 py-3"
export const SETTINGS_TEXT = "flex min-w-48 flex-1 flex-col gap-0.5 w-narrow:contents"
export const SETTINGS_NAME = "text-body text-foreground w-narrow:text-title"
export const SETTINGS_NOTE = "text-meta text-muted-foreground [&_a]:text-primary"
export const SETTINGS_CONTROL =
  "flex max-w-full min-w-0 flex-none items-center justify-end gap-2 w-narrow:col-start-2 w-narrow:row-start-1 w-narrow:max-w-[55vw]"
export const SETTINGS_VALUE =
  "max-w-90 min-w-0 truncate font-mono text-meta text-muted-foreground [overflow-wrap:anywhere]"

export const SETTINGS_OPEN_ROW = "flex min-h-13 w-full items-center gap-3 py-2 text-left active:bg-accent"
export const SETTINGS_TEXT_STACK = "flex min-w-0 flex-1 flex-col gap-0.5"
export const SETTINGS_ADD_ROW =
  "flex min-h-11 w-full items-center py-2 text-left font-sans text-title text-primary active:bg-accent"

export const FEEDBACK_FOOTNOTE = "w-narrow:order-last"
export const FEEDBACK_BAR =
  "flex flex-wrap items-center justify-between gap-2.5 w-narrow:flex-col w-narrow:items-stretch w-narrow:[&>fieldset]:self-start"

export const SETTINGS_STATUS = "m-0 py-3 text-body text-muted-foreground"

export const SETTINGS_INPUT = `${FIELD_FRAME} ${FORM_HEIGHT} px-2.5 py-1.5 font-sans text-body`
export const SETTINGS_FONT_SAMPLE_MONO = "min-w-0 truncate font-mono text-meta text-foreground"
export const SETTINGS_FONT_SAMPLE_UI = "min-w-0 truncate font-sans text-body text-foreground"
export const SETTINGS_FIELD = "flex flex-col gap-1.5"
export const SETTINGS_ACTIONS = "flex flex-wrap items-center justify-end gap-2.5"

export const CONFIRM_INLINE =
  "flex flex-col gap-2 rounded-sm border-hairline border-border bg-secondary px-3 py-2.5 [&_p]:m-0 [&_p]:text-meta [&_p]:text-muted-foreground"
export const SETTINGS_PANEL = "flex items-center gap-2.5 rounded-sm bg-secondary px-3 py-2 text-meta"

export const ENG_LIST = "grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-3 border-t-hairline border-t-border"
export const engItemClass = (dragging: boolean, lifted: boolean): string =>
  `group/item col-span-full grid grid-cols-subgrid border-b-hairline border-b-border ${dragging ? "transition-transform duration-150 ease-out motion-reduce:transition-none" : ""} ${lifted ? "relative z-1" : ""}`
export const ENG_ROW = "group/eng relative col-span-full grid grid-cols-subgrid items-center py-1.5 pr-1"
const FOCUS = "focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
export const ENG_SUMMARY = `flex min-w-0 items-center gap-3 rounded-sm py-1.5 text-left after:absolute after:inset-y-0 after:-inset-x-6 after:rounded-sm after:content-[''] group-hover/eng:after:bg-accent group-data-lifted/item:after:bg-primary-soft ${FOCUS}`
export const ENG_GRIP =
  "absolute top-1/2 -left-5 z-1 -translate-y-1/2 cursor-grab text-subtle-foreground opacity-0 group-hover/eng:opacity-100 group-data-lifted/item:opacity-100 touch:hidden"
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
  `inline-flex items-center gap-1.5 text-meta leading-[inherit] ${tone === "error" ? "text-destructive" : "text-muted-foreground"}`
export const engDotClass = (tone: EngTone): string => `size-1.75 flex-none rounded-full ${DOT[tone]}`

export const ENG_PILL =
  "rounded-full bg-primary-soft px-3 py-0.5 font-sans text-meta font-medium normal-nums capitalize text-primary"
export const ENG_MAKE_DEFAULT =
  "rounded-full border-hairline border-border px-3 py-0.5 text-meta leading-[inherit] whitespace-nowrap text-muted-foreground opacity-0 transition-opacity duration-120 ease-[ease] group-hover/eng:opacity-100 group-focus-within/eng:opacity-100 hover:border-border-strong hover:text-foreground motion-reduce:transition-none touch:opacity-100"

export const ENG_PHONE_ROW = "relative flex min-h-13 items-center gap-3 px-3 py-2"
export const ENG_PHONE_OPEN =
  "flex min-w-0 flex-1 items-center gap-3 text-left after:absolute after:inset-0 after:content-[''] active:after:bg-accent focus-visible:outline-none focus-visible:after:bg-accent"
export const ENG_PHONE_NAME = "truncate font-sans text-title text-foreground"
export const ENG_PHONE_TRAIL = "relative z-1 flex flex-none items-center"
export const ENG_PHONE_CHEVRON = "block text-subtle-foreground"
export const ENG_PHONE_DEFAULT = "text-primary capitalize"
export const ENG_SHEET_FACTS = "px-2 pt-1 pb-3"

export const ENG_DETAIL_AREA = "mr-1 mb-3 ml-10 flex flex-col gap-2.5 py-1"
export const engCollapseClass = (open: boolean): string =>
  `col-span-full grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`
export const ENG_COLLAPSE_INNER = "min-h-0 overflow-hidden"
export const ENG_ABSENT_HEAD =
  "flex w-full items-center gap-2 rounded-sm py-2 text-left text-meta text-subtle-foreground touch:min-h-11 touch:px-3"
export const ENG_ABSENT_ROW = "flex min-w-0 items-center gap-3 py-1.5"
export const ENG_ABSENT_COMMAND = "truncate font-mono text-meta text-subtle-foreground"
export const ENG_FACTS = "m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3.5 gap-y-1.5 text-meta leading-[1.5]"
export const ENG_FACTS_RULED =
  "m-0 grid grid-cols-[max-content_minmax(0,1fr)] text-meta leading-[1.5] *:border-t-hairline *:border-t-border *:py-2 [&>dt]:pr-3.5 [&>:nth-child(-n+2)]:border-t-0 [&>:nth-child(-n+2)]:pt-0"
export const ENG_FACT_TERM = "text-subtle-foreground"
export const engFactClass = (warn: boolean, quiet = false): string =>
  `m-0 wrap-anywhere ${warn ? "text-warning" : quiet ? "text-muted-foreground" : "text-foreground"}`
export const ENG_FACT_PATH = "font-mono"
export const ENG_FACT_COMMAND = "flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1"
export const ENG_ACTIONS = "flex items-center gap-2"
export const ENG_COMMAND_FORM = "flex min-w-0 flex-1 items-center gap-2"
export const ENG_ACTION_END = "ml-auto"
export const ENG_RENAME_INPUT = "flex-1 px-2 py-1.25"
export const ENG_UPTODATE = "text-meta leading-[inherit] text-success"

export const LINE_ROW = "flex items-center gap-3 py-2.5"
export const LINE_MAIN = "flex min-w-0 flex-1 flex-col gap-0.5"

export const TIER_ROW = "flex flex-col gap-1 py-3 w-narrow:py-0"
export const TIER_HEAD = "flex items-baseline gap-3"
export const TIER_EDITOR = "flex flex-col gap-2.5 pt-2 w-narrow:pb-3"

export const THEME_GRID = "grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2"
export const THEME_BROWSE_PHONE = "flex min-h-11 w-full items-center gap-3 text-left"
export const THEME_GROUP_LABEL = "m-0 pb-1.5 text-meta font-medium text-subtle-foreground"
export const themeCardClass = (active: boolean): string =>
  active ? "border-primary bg-primary-soft" : "border-border hover:bg-accent"
export const THEME_SWATCH = "flex h-9 overflow-hidden rounded-xs border-hairline"
export const THEME_SWATCH_RAIL = "flex w-2/5 flex-col gap-0.75 p-1"
export const THEME_SWATCH_PANE = "flex min-w-0 flex-1 flex-col gap-0.75 p-1"
export const THEME_SWATCH_BAR = "h-0.75 rounded-xs"
export const THEME_SWATCH_DOTS = "mt-auto flex gap-0.75"
export const THEME_SWATCH_DOT = "size-1 rounded-xs"
export const THEME_CARD_NAME = "flex min-w-0 items-baseline gap-1.5 font-sans text-meta"

export const BENTO = "grid grid-cols-2 gap-2.5 @max-[40rem]:grid-cols-1 w-narrow:grid-cols-1"
export const BENTO_SPAN = "col-span-2 @max-[40rem]:col-span-1 w-narrow:col-span-1"
export const bentoCardClass = (wide = false): string =>
  `flex min-w-0 flex-col gap-2.5 rounded-md border-hairline border-border bg-card p-3.5 w-narrow:rounded-[12px] w-narrow:border-0 w-narrow:p-3 ${wide ? BENTO_SPAN : ""}`
export const MACHINE_LIST =
  "m-0 flex list-none flex-col rounded-md border-hairline border-border bg-card px-3.5 py-0 [&>li+li]:border-t-hairline [&>li+li]:border-t-border"
export const MACHINE_HEAD = "flex items-center justify-between gap-3 pb-1.5 [&>h2]:pb-0"
export const MACHINE_ROW = "flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 py-2"
export const MACHINE_NAME = "w-32 flex-none truncate text-body text-foreground"
export const MACHINE_MARK = "w-36 flex-none truncate text-meta"
export const MACHINE_DETAIL = "min-w-56 flex-1 truncate text-meta text-muted-foreground"
export const TOKEN_RECENT_ROW = "grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] gap-2"
export const CARD_NAME_LINE = "flex min-w-0 items-baseline gap-2"
export const CARD_HEAD = "flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2"
export const CARD_HEAD_TITLE = "flex min-w-0 grow basis-60 items-center gap-3"

export const foldClass = (open: boolean): string =>
  `grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`
