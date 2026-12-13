import { SQUARE } from "./glass.ts"
import { GROW as GROWS } from "./grow.ts"
import { COMPOSER_FRAME, KICKER } from "./text.ts"

export const NEW_SESSION =
  "flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto p-4 narrow:px-3 keyboard:py-1.5 keyboard:[container-type:size] font-mono text-meta leading-[1.5] font-normal not-italic normal-nums"
export const HERO =
  "flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 overflow-hidden text-center keyboard:hidden"

export const COMPOSER = "relative mx-auto flex w-full max-w-[104ch] flex-none flex-col gap-2 keyboard:mt-auto"
export const SESSION_COMPOSER = `${COMPOSER} narrow:flex-row narrow:flex-wrap narrow:[&>div]:w-full`
export const NOTE = "order-first narrow:order-last flex flex-none flex-col gap-1"
export const CARD = `relative flex flex-col gap-2 ${COMPOSER_FRAME} px-3 py-2.5 keyboard:min-h-0 keyboard:max-h-[100cqh] keyboard:py-2`
const ACTIONS = "flex flex-none items-center justify-end gap-1.5"
export const CARD_ACTIONS = `${ACTIONS} flex-wrap`
export const HANDOFF_ACTIONS = `${ACTIONS} w-narrow:[&_[data-field=engine]]:min-h-11 touch:[&_[data-field=engine]]:min-h-11`
export const PROMPT_BOX = "relative flex min-h-0 flex-1 flex-col"
export const PROMPT = `${GROWS} min-h-[4.5em] keyboard:min-h-[2.5em] keyboard:max-h-full w-full bg-transparent text-foreground [border:0] [outline:0]`
export const OPTIONS = "flex flex-none items-start gap-1.5 narrow:contents"
export const OPTION_ITEMS =
  "flex min-w-0 flex-wrap items-center gap-1.5 narrow:w-full narrow:order-first narrow:gap-2 narrow:[&_button[data-field=more]]:w-11 narrow:[&_button[data-field=more]]:justify-center motion-safe:animate-options-in"
export const ADVANCED = "narrow:order-[-1] narrow:size-11 narrow:justify-center narrow:self-end"
export const BAR =
  "group/bar @container/bar flex items-center gap-1.5 narrow:contents narrow:[&_button[aria-pressed]]:order-[-2] narrow:[&_button]:h-11 narrow:[&_button]:justify-center narrow:[&_button]:px-1.5 narrow:[&_button[aria-pressed]]:w-11 narrow:[&_button[data-field]]:w-full narrow:[&_button_svg]:size-5"
const PHONE_GROUP =
  "narrow:contents narrow:[&>span]:order-[-2] narrow:[&>span]:flex-1 narrow:[&>span:has(>button[data-field=branch])]:order-[-3] narrow:[&>span:has(>button[data-field=branch])]:basis-full"
export const ENGINE_MARKS = "flex min-h-[1lh] items-center gap-1.5"
export const TIGHT_WORD = "wide:group-data-tight/bar:sr-only"
export const TIGHT_MARK = "hidden wide:group-data-tight/bar:contents narrow:contents"
export const BAR_GROUP = `flex min-w-0 group-data-measuring/bar:min-w-max items-center gap-1.5 ${PHONE_GROUP}`
export const BAR_GROUP_END = `group/end ml-auto flex min-w-0 flex-none items-center gap-1.5 ${PHONE_GROUP}`
export const GROW = "flex-1"
export const cardIcon = (on = false): string =>
  `flex h-7 min-w-7 touch:min-h-11 touch:min-w-11 narrow:min-h-11 narrow:min-w-11 cursor-pointer items-center justify-center rounded-sm px-1 narrow:first:-ml-1.25 has-[:disabled]:opacity-60 disabled:opacity-60 hover:bg-accent hover:text-foreground ${on ? "text-primary" : "text-muted-foreground"}`
export const cardKey = (): string =>
  "flex size-7 touch:size-11 narrow:size-11 flex-none cursor-pointer items-center justify-center rounded-sm bg-accent text-foreground hover:bg-selected disabled:opacity-60"
export const ICON = "size-3.5 flex-none"

export const CHIP_WORD = "narrow:sr-only"

const CHIP_FLOOR = "min-w-8.5"

const CHIP_PRESS =
  "transition-[scale,background-color,color] duration-150 ease-snap active:scale-97 active:bg-accent active:text-foreground motion-reduce:transition-none motion-reduce:active:scale-none"

export const chipClass = (on = false): string =>
  `inline-flex min-w-0 max-w-[28ch] narrow:max-w-full ${CHIP_FLOOR} items-center gap-1.5 overflow-hidden rounded-sm narrow:${SQUARE} ${CHIP_PRESS} border-hairline px-2.5 py-0.75 text-ellipsis whitespace-nowrap touch:py-1.75 touch:min-h-11 narrow:min-h-11 narrow:text-[15px] hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground ${
    on
      ? "border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-primary-soft text-primary"
      : "border-transparent text-muted-foreground narrow:border-border"
  }`
export const TOGGLE_DISABLED = "disabled:cursor-default disabled:opacity-60"
export const dictateChip = (recording: boolean): string =>
  `${chipClass(recording)} min-w-[9ch] justify-center ${TOGGLE_DISABLED}`
export const DICTATE_PRESS = "touch-none select-none [-webkit-touch-callout:none]"

export type ChipYield = boolean | "high" | "keep" | "trail"

export const chipWrap = (yields: ChipYield = false): string => {
  if (yields === "trail") return `group/chip relative inline-flex ${CHIP_FLOOR} shrink-0 narrow:ml-auto`
  if (yields === "keep") {
    return `group/chip relative inline-flex ${CHIP_FLOOR} narrow:max-w-full narrow:shrink wide:group-data-tight/bar:min-w-0 wide:group-data-tight/bar:shrink`
  }
  if (yields === "high") {
    return `group/chip relative inline-flex ${CHIP_FLOOR} narrow:min-w-15 narrow:shrink wide:group-data-tight/bar:min-w-0 wide:group-data-tight/bar:shrink`
  }
  if (yields) {
    return `group/chip relative inline-flex ${CHIP_FLOOR} narrow:min-w-0 narrow:shrink wide:group-data-tight/bar:min-w-0 wide:group-data-tight/bar:shrink`
  }
  return `group/chip relative inline-flex ${CHIP_FLOOR} narrow:shrink-0`
}
export const popClass = (
  leaving = false,
  o: { readonly align?: "start" | "end"; readonly sans?: boolean } = {},
): string =>
  `fixed top-0 left-0 z-30 flex max-h-[min(50vh,420px)] w-max max-w-[min(52ch,calc(100vw-16px))] min-w-[min(34ch,calc(100vw-16px))] flex-col overflow-hidden rounded-md border-hairline border-border-strong bg-popover shadow-popover ${
    o.sans
      ? "font-sans text-body leading-[1.4]"
      : "font-mono text-meta leading-[1.5] font-normal not-italic normal-nums"
  } ${o.align === "end" ? "origin-bottom-right" : "origin-bottom-left"} ${
    leaving ? "pointer-events-none motion-safe:animate-pop-out" : "motion-safe:animate-pop-in"
  }`
export const POP = popClass(false)

export const MENU =
  "flex min-h-0 flex-col gap-1 overflow-x-hidden overflow-y-auto p-1.5 [outline:0] w-narrow:px-3 w-narrow:pt-1 w-narrow:pb-1"
export const WIDE_MENU = `${MENU} w-[52ch] max-w-full`
export const MENU_NOTE = "max-w-[34ch] px-2 pb-1 text-meta text-muted-foreground w-narrow:max-w-none"
export const ROWS = "flex min-h-0 flex-col overflow-x-hidden overflow-y-auto"
export const RULE = "mx-2 my-1 flex-none border-t border-t-border"
export const MENU_INPUT =
  "w-full rounded-none border-0 [border-bottom:var(--hairline)_solid_var(--line-faint)] bg-transparent px-2 py-2 font-mono text-meta font-normal normal-nums text-foreground focus-visible:outline-none"
export const HEADING = `sticky top-0 z-1 ${KICKER} bg-popover px-2 pt-1.5 pb-0.5 text-left text-muted-foreground w-narrow:bg-card w-narrow:pt-1 w-narrow:pb-1.5 w-narrow:text-body w-narrow:font-semibold w-narrow:text-foreground`

export const rowClass = (o: { readonly cursor: boolean; readonly dim?: boolean }): string =>
  `flex w-full items-baseline gap-2 rounded-[calc(var(--radius)-6px)] px-2 py-1 text-left transition-colors duration-120 motion-reduce:transition-none touch:py-2.5 w-narrow:min-h-11 w-narrow:items-center w-narrow:rounded-sm w-narrow:py-2 w-narrow:active:bg-accent disabled:cursor-default disabled:opacity-50 ${
    o.dim ? "text-subtle-foreground" : "text-foreground"
  } ${o.cursor ? "bg-accent" : ""}`
export const DIM = "ml-auto pl-3"
export const CHECK = `${DIM} flex-none text-primary`
export const CHECK_AFTER = "flex-none text-primary"
export const SUBMENU_DIM = `${DIM} inline-flex items-center gap-1`
export const CLIP = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
export const CHIP_TEXT = `${CLIP} narrow:max-w-[13ch]`
export const CLIP_HEAD = `${CLIP} [direction:rtl]`
export const OPTION_TEXT = "flex min-w-0 flex-col"
export const OPTION_DETAIL = "max-w-[34ch] whitespace-normal text-meta text-muted-foreground"
export const NAME = "flex-none whitespace-nowrap"
export const EMPTY_NOTE = "mx-2 my-1"
export const GROUP = "mx-2 mt-2 mb-0.5"
export const HINT = "m-0 flex-none border-t-hairline border-t-border px-2 pt-1.5 pb-0.5"

export const FIELD = "flex flex-col gap-0.5 px-2 py-0.5"
export const BRANCHES = "min-w-[36ch] max-w-full w-narrow:min-w-0"
export const LATER = "flex flex-wrap items-center justify-end gap-1.5 px-2 py-1.5"
