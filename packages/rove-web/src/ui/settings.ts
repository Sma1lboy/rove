/**
 * Settings: a dialog holding a grouped section list beside one section, its rows, and the sections' own parts.
 * One type rule: sans for every word the user reads; mono only for paths, commands, chords and codes.
 */
import { OVERLAY_BASE } from "./overlay.ts"
import { FIELD_FRAME } from "./text.ts"

/** On a phone the dialog is the whole screen. */
export const SETTINGS_OVERLAY = `${OVERLAY_BASE} w-narrow:pt-0`
/** A fixed height, so switching sections never moves the box; the section scrolls inside it. */
export const SETTINGS_DIALOG =
  "dialog relative m-0 flex h-[min(640px,80vh)] w-[min(880px,calc(100vw-32px))] overflow-hidden rounded-md border-hairline border-line bg-surface text-inherit shadow-dialog focus:outline-none motion-safe:animate-rise-in [.is-leaving_&]:animate-sink-out w-narrow:motion-safe:animate-push-in w-narrow:[.is-leaving_&]:animate-push-out w-narrow:bg-paper w-narrow:h-dvh w-narrow:w-screen w-narrow:flex-col w-narrow:rounded-none w-narrow:border-0 w-narrow:pt-[env(safe-area-inset-top)] w-narrow:translate-x-[var(--back-x,0px)] w-narrow:px-0 w-narrow:pb-[env(safe-area-inset-bottom)] short:h-[calc(100dvh-24px)]"
export const SETTINGS_CLOSE =
  "absolute top-3 right-3 z-1 grid size-7 place-items-center rounded-sm text-display leading-none text-muted hover:bg-inset hover:text-ink focus-visible:bg-inset focus-visible:text-ink touch:size-10"
/**
 * The open section. Mid back swipe it rides the finger (`--back-x`) over the list, inside the dialog's own padding.
 * On a phone it pushes in from the right; swiping keeps that animation, so springing back does not replay it.
 */
export const settingsPageClass = (swiping: boolean): string =>
  `flex min-h-0 min-w-0 flex-1 flex-col w-narrow:motion-safe:animate-push-in ${
    swiping
      ? "absolute inset-0 z-1 translate-x-(--back-x) bg-surface [padding:inherit] shadow-dialog w-narrow:bg-paper"
      : ""
  }`

/** On a phone: iOS's grouped list on the page's ground, a large title, then a card per group. */
export const SETTINGS_NAV =
  "flex w-56 flex-none flex-col gap-5 overflow-y-auto scrollbar-none [border-right:var(--hairline)_solid_var(--line)] px-2.5 py-4"
export const SETTINGS_NAV_TITLE = "m-0 px-2 pb-0.5 font-sans text-title font-semibold normal-nums text-ink"
export const SETTINGS_NAV_TOP = "flex flex-col gap-2.5"
/** Search input in the sidebar (desktop) or under the large title (phone). */
export const SETTINGS_SEARCH_WRAP = "relative flex items-center"
export const SETTINGS_SEARCH_ICON =
  "pointer-events-none absolute left-2.5 block size-3.5 text-subtle w-narrow:left-3 w-narrow:size-4"
export const SETTINGS_SEARCH_INPUT = `${FIELD_FRAME} w-full py-1.25 pr-7 pl-7.5 font-sans text-body w-narrow:min-h-10 w-narrow:rounded-[10px] w-narrow:border-0 w-narrow:bg-surface w-narrow:py-2 w-narrow:pr-9 w-narrow:pl-9`
export const SETTINGS_SEARCH_CLEAR =
  "absolute right-1 grid size-5.5 place-items-center rounded-xs text-body leading-none text-muted hover:bg-hover hover:text-ink focus-visible:outline-1 focus-visible:outline-focus w-narrow:right-1.5 w-narrow:size-7"
/** Right-pane search results list (desktop). */
export const SETTINGS_RESULTS =
  "flex flex-col border-t-hairline border-t-line [&>*]:border-b-hairline [&>*]:border-b-line"
export const settingsResultClass = (selected: boolean): string =>
  `flex w-full flex-col gap-0.5 px-2.5 py-2.5 text-left transition-none focus-visible:outline-1 focus-visible:outline-offset-[-1px] focus-visible:outline-focus ${selected ? "bg-menu" : "hover:bg-hover"}`
export const SETTINGS_RESULT_HEAD = "flex w-full min-w-0 items-baseline justify-between gap-3"
export const SETTINGS_RESULT_PATH = "flex-none whitespace-nowrap font-mono text-meta text-subtle"
/** Temporary highlight wash when jumping to a setting from search. Radius stays off at rest so row hairlines stay straight. */
export const SETTINGS_FLASH =
  "data-[setting-flash=true]:-mx-2 data-[setting-flash=true]:rounded-sm data-[setting-flash=true]:border-b-transparent data-[setting-flash=true]:bg-accent-soft data-[setting-flash=true]:px-2 w-narrow:data-[setting-flash=true]:mx-0 w-narrow:data-[setting-flash=true]:rounded-none w-narrow:data-[setting-flash=true]:px-3"
export const SETTINGS_NAV_GROUP = "flex flex-col gap-0.5"
/** A group's name above its sections: small mono and faint, so it never reads as one more section. */
export const SETTINGS_NAV_LABEL = "m-0 px-2 pb-1 font-mono text-meta font-normal text-subtle"
export const SETTINGS_CARD = "flex flex-col gap-0.5"
/** Sections in ink in every group: a lighter step for one group lands on its label's grey and the two read as one list. */
export const settingsNavItemClass = (active: boolean): string =>
  `flex items-center rounded-sm px-2 py-1.25 text-left font-sans text-body text-ink touch:min-h-10 ${active ? "bg-menu" : "hover:bg-hover"}`
/** A phone's section row: its chevron, and its glyph (plain and muted, 20px, one column). */
export const SETTINGS_NAV_CHEVRON = "ml-auto block text-subtle"
export const SETTINGS_NAV_ICON =
  "block size-5 flex-none fill-none stroke-current text-muted [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.4]"
/** The usage readings on a phone: a card of their own at the list's end. */
export const SETTINGS_USAGE_CARD = "rounded-[12px] bg-surface px-3 py-1"

export const SETTINGS_SCROLL = "min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-none"
/** The section: its title, then groups spaced twice as far as their rows. */
export const SETTINGS_COLUMN =
  "flex w-full flex-col gap-7 px-8 pt-7 pb-10 w-narrow:gap-4 w-narrow:px-3 w-narrow:pt-0 w-narrow:pb-10"
export const SETTINGS_HEAD = "flex flex-col gap-1 pr-8 w-narrow:pr-0"
export const SETTINGS_TITLE = "m-0 font-sans text-display font-semibold normal-nums text-ink"
export const SETTINGS_DESC = "m-0 text-body text-muted w-narrow:px-3 w-narrow:text-meta"
export const SETTINGS_BODY = "flex flex-col gap-7 w-narrow:gap-4"

/** A group: an optional name and note, then its rows between hairlines. */
export const SETTINGS_GROUP = "flex flex-col"
/** A setting's sample, under its note: what the current pick looks like. */
export const SETTINGS_SAMPLE = "mt-1.5 flex min-w-0"
export const SETTINGS_SAMPLE_ROWS = "flex min-w-0 flex-wrap gap-x-4 text-meta"
export const SETTINGS_SAMPLE_ROW = "inline-flex min-h-6.5 min-w-0 items-center gap-2"
/** A phone drops it: unless the border flows, it is an empty box. */
export const SETTINGS_SAMPLE_PANE = "block h-7 w-36 rounded-md border-hairline border-line bg-paper w-narrow:hidden"
/** On a phone: a caption above the group's card. */
export const SETTINGS_GROUP_LABEL =
  "m-0 pb-1.5 font-sans text-meta font-medium normal-nums text-muted w-narrow:px-3 w-narrow:font-normal w-narrow:text-subtle"
/** On a phone: a footnote under the card. */
export const SETTINGS_GROUP_HINT =
  "m-0 pb-2 text-meta text-subtle w-narrow:order-last w-narrow:px-3 w-narrow:pt-1.5 w-narrow:pb-0"
/** On a phone the rows share one rounded card, a hairline between them and none around. */
export const SETTINGS_ROWS =
  "flex flex-col border-t-hairline border-t-line [&>*]:border-b-hairline [&>*]:border-b-line w-narrow:overflow-hidden w-narrow:rounded-[12px] w-narrow:border-t-0 w-narrow:bg-surface w-narrow:[&>*]:px-3 w-narrow:[&>*:last-child]:border-b-0"

/**
 * A row: name and note on the left, the control on the right. On a phone the name and control share the first line
 * and the note and sample run full width under them (`ROW_*` place the parts; `SETTINGS_TEXT` dissolves into the grid).
 */
const ROW_GRID =
  "w-narrow:grid w-narrow:grid-cols-[minmax(0,1fr)_auto] w-narrow:items-center w-narrow:gap-x-3 w-narrow:gap-y-0.5"
export const SETTINGS_ROW = `flex items-center justify-between gap-x-6 gap-y-2 py-3 w-narrow:min-h-11 ${ROW_GRID}`
/** A switch: its row never wraps on a desktop. */
export const SETTINGS_ROW_INLINE = `flex items-center justify-between gap-x-6 py-3 ${ROW_GRID}`
export const ROW_NAME = "w-narrow:col-start-1 w-narrow:row-start-1 w-narrow:line-clamp-2"
export const ROW_UNDER = "w-narrow:col-span-2"
/** A wide control (a picker, a form) under the row's text. */
export const SETTINGS_ROW_STACK = "flex flex-col gap-3 py-3"
export const SETTINGS_TEXT = "flex min-w-0 flex-1 flex-col gap-0.5 w-narrow:contents"
export const SETTINGS_NAME = "text-body text-ink w-narrow:text-title"
export const SETTINGS_NOTE = "text-meta text-muted [&_a]:text-accent"
export const SETTINGS_CONTROL =
  "flex min-w-0 flex-none items-center justify-end gap-2 w-narrow:col-start-2 w-narrow:row-start-1 w-narrow:max-w-[55vw]"
/** A path, command or value the Mac holds: the one place a row's text is mono. */
export const SETTINGS_VALUE = "max-w-90 min-w-0 truncate font-mono text-meta text-muted [overflow-wrap:anywhere]"

/** A phone row that opens or unfolds something (a snippet, a tier): its text, then `›` at the right. */
export const SETTINGS_OPEN_ROW = "flex min-h-13 w-full items-center gap-3 py-2 text-left active:bg-hover"
/** An open row's name over its note. */
export const SETTINGS_TEXT_STACK = "flex min-w-0 flex-1 flex-col gap-0.5"
/** A phone group's last row that adds one more (Add snippet), in the accent. */
export const SETTINGS_ADD_ROW =
  "flex min-h-11 w-full items-center py-2 text-left font-sans text-title text-accent active:bg-hover"

/** Feedback's note on where an issue goes: under the page's intro on a desktop, a footnote under its button on a phone. */
export const FEEDBACK_FOOTNOTE = "w-narrow:order-last"
/** Feedback's kind on the left, its two ways to send on the right; a phone stacks them, the buttons a full-width row. */
export const FEEDBACK_BAR =
  "flex flex-wrap items-center justify-between gap-2.5 w-narrow:flex-col w-narrow:items-stretch w-narrow:[&>fieldset]:self-start"

/** A line of status text in a section (loading, empty, a verdict). */
export const SETTINGS_STATUS = "m-0 py-3 text-body text-muted"

/** A text field in a settings row or form. */
export const SETTINGS_INPUT = `${FIELD_FRAME} px-2.5 py-1.5 font-sans text-body`
export const SETTINGS_NUMBER = `${SETTINGS_INPUT} w-24 text-right`
export const SETTINGS_FIELD = "flex flex-col gap-1.5"
export const SETTINGS_ACTIONS = "flex flex-wrap items-center justify-end gap-2.5"

/** An inline yes/no under a row (reset, restart, disconnect). */
export const CONFIRM_INLINE =
  "flex flex-col gap-2 rounded-sm border-hairline border-line bg-inset px-3 py-2.5 [&_p]:m-0 [&_p]:text-meta [&_p]:text-muted"
/** A sub-panel under a row: the device flow, a tier editor. */
export const SETTINGS_PANEL = "flex items-center gap-2.5 rounded-sm bg-inset px-3 py-2 text-meta"

/** Engines: one row per engine under a two-word column head. */
const ENG_GRID = "grid grid-cols-[minmax(0,1fr)_104px_72px] items-center gap-3"
export const ENG_LIST = "flex flex-col"
export const ENG_LIST_HEAD = `${ENG_GRID} pb-1.5 pl-7.5 font-sans text-meta font-medium normal-nums text-subtle [&>span:not(:first-child)]:text-center`
export const ENG_ITEM = "border-b-hairline border-b-line first:border-t-hairline first:border-t-line"
/** `group/eng`: the make-default button shows while its row is hovered or focused. No hover wash: it stacked on the open details' fill as two greys. */
export const ENG_ROW = `${ENG_GRID} group/eng rounded-sm py-1.5 pr-1 pl-0`
const FOCUS = "focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus"
export const ENG_SUMMARY = `flex min-w-0 items-center gap-2 rounded-sm py-1.5 pr-0 pl-1.5 text-left ${FOCUS}`
export const engChevronClass = (open: boolean): string => `mx-0.5 ${open ? "text-muted" : "text-subtle"}`
export const ENG_TITLE = "flex min-w-0 flex-col gap-0.5"
export const engNameClass = (off: boolean): string =>
  `truncate text-body leading-[inherit] font-medium ${off ? "text-muted" : "text-ink"}`
export const ENG_SUB = "ml-2 text-meta leading-[inherit] font-normal text-subtle"

export type EngTone = "ready" | "attention" | "error" | "absent"
const DOT: Record<EngTone, string> = {
  ready: "bg-success",
  attention: "bg-warning",
  error: "bg-error",
  absent: "bg-subtle",
}
export const engStatusClass = (tone: EngTone): string =>
  `inline-flex items-center gap-1.5 text-meta leading-[inherit] ${tone === "error" ? "text-error" : "text-muted"}`
export const engDotClass = (tone: EngTone): string => `size-1.75 flex-none rounded-full ${DOT[tone]}`

export const ENG_DEFAULT = "flex justify-center"
export const ENG_PILL =
  "rounded-full bg-accent-soft px-2.5 py-0.5 font-sans text-meta font-medium normal-nums capitalize text-accent"
export const ENG_MAKE_DEFAULT =
  "rounded-full border-hairline border-line px-2.5 py-0.5 text-meta leading-[inherit] whitespace-nowrap text-muted opacity-0 transition-opacity duration-120 ease-[ease] group-hover/eng:opacity-100 group-focus-within/eng:opacity-100 hover:border-line-active hover:text-ink motion-reduce:transition-none touch:opacity-100"

/**
 * A phone's engine row (in a `PhoneGroup`): logo, name over status, then its switch and `›`. The whole row opens the
 * engine's sheet (`ENG_PHONE_OPEN` stretches over it); the switch sits above that.
 */
export const ENG_PHONE_ROW = "relative flex min-h-13 items-center gap-3 px-3 py-2"
export const ENG_PHONE_OPEN =
  "flex min-w-0 flex-1 items-center gap-3 text-left after:absolute after:inset-0 after:content-[''] active:after:bg-hover focus-visible:outline-none focus-visible:after:bg-hover"
export const ENG_PHONE_NAME = "truncate font-sans text-title text-ink"
export const ENG_PHONE_TRAIL = "relative z-1 flex flex-none items-center"
export const ENG_PHONE_CHEVRON = "block text-subtle"
/** The default engine's word on its status line: quiet, in the accent. */
export const ENG_PHONE_DEFAULT = "text-accent capitalize"
/** An engine sheet's facts, inset to the sheet rows' text. */
export const ENG_SHEET_FACTS = "px-2 pt-1 pb-3"

/** Open details: indented under the name, no fill of their own; the row's hairlines frame them. */
export const ENG_DETAIL_AREA = "mt-0 mr-1 mb-3 ml-7 flex flex-col gap-2.5 px-1.5 py-1"
export const ENG_FACTS = "m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3.5 gap-y-1.5 text-meta leading-[1.5]"
export const ENG_FACT_TERM = "text-subtle"
export const engFactClass = (warn: boolean): string => `m-0 wrap-anywhere ${warn ? "text-warning" : "text-ink"}`
export const ENG_ACTIONS = "flex items-center gap-2"
export const ENG_RENAME_INPUT = "flex-1 px-2 py-1.25"
export const ENG_UPTODATE = "text-meta leading-[inherit] text-success"

/** A line in a list of things on this machine (a machine's GitHub sign-in, a plugin, a mod). */
export const LINE_ROW = "flex items-center gap-3 py-2.5"
export const LINE_MAIN = "flex min-w-0 flex-1 flex-col gap-0.5"
/** One line, cut with an ellipsis; `wrap` lets a description run onto more lines. */
export const lineDetailClass = (wrap = false): string =>
  `overflow-hidden text-ellipsis text-meta text-muted ${wrap ? "whitespace-normal" : "whitespace-nowrap"}`

/** Auto routing: a tier is a row whose editor opens under it. */
/** On a phone the row's open button carries the padding. */
export const TIER_ROW = "flex flex-col gap-1 py-3 w-narrow:py-0"
export const TIER_HEAD = "flex items-baseline gap-3"
export const TIER_EDITOR = "flex flex-col gap-2.5 pt-2 w-narrow:pb-3"

/** Appearance → Theme: small tiles, each a miniature window in that theme's own colours. */
export const THEME_GRID = "grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2"
/** A phone's "Browse more" disclosure: the whole line, `›` at its right turning down while open. */
export const THEME_BROWSE_PHONE = "flex min-h-11 w-full items-center gap-3 text-left"
export const THEME_GROUP_LABEL = "m-0 pb-1.5 text-meta font-medium text-subtle"
/** With `<Button variant="card">`: the picked card's border and fill. */
export const themeCardClass = (active: boolean): string =>
  active ? "border-accent bg-accent-soft" : "border-line hover:bg-hover"
/** The miniature window: a rail and a pane, painted in the card's own theme (inline colours, not tokens). */
export const THEME_SWATCH = "flex h-9 overflow-hidden rounded-xs border-hairline"
export const THEME_SWATCH_RAIL = "flex w-2/5 flex-col gap-0.75 p-1"
export const THEME_SWATCH_PANE = "flex min-w-0 flex-1 flex-col gap-0.75 p-1"
export const THEME_SWATCH_BAR = "h-0.75 rounded-xs"
export const THEME_SWATCH_DOTS = "mt-auto flex gap-0.75"
export const THEME_SWATCH_DOT = "size-1 rounded-xs"
export const THEME_CARD_NAME = "flex min-w-0 items-baseline gap-1.5 font-sans text-meta"

/** Connectors: one card per account and per machine, two across; a card's state sits in its top-right corner. */
export const BENTO = "grid grid-cols-2 gap-2.5 w-narrow:grid-cols-1"
/** On a phone a card is a grouped list's card: no border, the same corners and inset. */
export const bentoCardClass = (wide = false): string =>
  `flex min-w-0 flex-col gap-2.5 rounded-md border-hairline border-line bg-surface p-3.5 w-narrow:rounded-[12px] w-narrow:border-0 w-narrow:p-3 ${wide ? "col-span-2 w-narrow:col-span-1" : ""}`
export const BENTO_HEAD = "flex min-w-0 items-center gap-3"
/** A connector card's head: mark, name and note, then its value and buttons, which drop to a line of their own when the card is too narrow for both. */
export const CARD_HEAD = "flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2"
export const CARD_HEAD_TITLE = "flex min-w-0 grow basis-60 items-center gap-3"
/** The group label with its one action at the right end of the same line. */
export const BENTO_TITLE = "flex items-center justify-between gap-3 pb-1.5 [&>h2]:pb-0"

/** A card's part that grows open and folds shut (its height animates); its one child needs `min-h-0 overflow-hidden`. */
export const foldClass = (open: boolean): string =>
  `grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`
