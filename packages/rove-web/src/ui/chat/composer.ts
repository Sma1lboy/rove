import { chipTint } from "@sma1lboy/rove-ui/chip.tsx"
import { GROW as GROWS } from "@sma1lboy/rove-ui/grow.ts"
import { CLIP, DIM, MENU, popClass } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { messageFrame } from "../controls/text.ts"

export const NEW_SESSION =
  "flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto p-4 narrow:px-3 [html:not([data-keyboard])_&]:narrow:pb-0 keyboard:py-1 keyboard:[container-type:size] font-sans text-meta leading-[1.5] font-normal not-italic normal-nums"
export const HERO =
  "flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-hidden text-center keyboard:hidden"

export const COMPOSER = "relative mx-auto flex w-full max-w-196 flex-none flex-col gap-2 keyboard:mt-auto"
export const SESSION_COMPOSER = `${COMPOSER} narrow:flex-row narrow:flex-wrap narrow:[&>div]:w-full narrow:[&>.contents>div]:w-full`
export const NOTE = "order-first narrow:order-last flex flex-none flex-col gap-1"
export const CARD = `relative flex flex-col gap-2 rounded-overlay ${messageFrame()} px-2.5 py-2 keyboard:min-h-0 keyboard:max-h-[100cqh] keyboard:py-2`
const ACTIONS = "flex flex-none items-center justify-end gap-1"
export const CARD_ACTIONS = `${ACTIONS} flex-wrap`
export const HANDOFF_ACTIONS = `${ACTIONS} w-narrow:[&_[data-field=engine]]:min-h-11 touch:[&_[data-field=engine]]:min-h-11 touch:[&_[data-field=engine]]:after:hidden`
export const PROMPT_BOX = "relative flex min-h-0 flex-1 flex-col text-display leading-[22px]"
export const PROMPT_PAD = "pl-1"
export const PROMPT = `${GROWS} ${PROMPT_PAD} min-h-[66px] keyboard:min-h-[2.5em] keyboard:max-h-full w-full bg-transparent text-foreground [border:0] [outline:0]`
export const OPTIONS = "flex flex-none items-start gap-1 narrow:contents"
export const OPTION_ITEMS =
  "flex min-w-0 flex-wrap items-center gap-1 narrow:w-full narrow:order-first narrow:gap-2 narrow:[&_button[data-field=later]]:w-11 narrow:[&_button[data-field=later]]:justify-center motion-safe:animate-options-in"
export const ADVANCED = "narrow:order-[-1] narrow:size-11 narrow:justify-center narrow:self-end"
const ENGINE_BY_BRANCH =
  "narrow:has-[button[data-field=branch]]:[&_span:has(>button[data-field=engine])]:order-[-3] narrow:has-[button[data-field=branch]]:[&_span:has(>button[data-field=engine])]:basis-3/5"
export const BAR = `group/bar @container/bar flex items-center gap-1 narrow:contents narrow:[&_button[aria-pressed]]:order-[-2] narrow:[&_button]:h-11 narrow:[&_button]:justify-center narrow:[&_button]:px-2 narrow:[&_button[aria-pressed]]:w-11 narrow:[&_button[data-field]]:w-full narrow:[&_button_svg]:size-5 ${ENGINE_BY_BRANCH}`
const PHONE_GROUP =
  "narrow:contents narrow:[&>span]:order-[-2] narrow:[&>span]:flex-1 narrow:[&>span:has(>button[data-field=branch])]:order-[-3] narrow:[&>span:has(>button[data-field=branch])]:basis-[calc(40%-8px)]"
export const ENGINE_MARKS = "flex min-h-[1lh] items-center gap-1"
export const TIGHT_WORD = "wide:group-data-tight/bar:sr-only"
export const TIGHT_MARK = "hidden wide:group-data-tight/bar:contents narrow:contents"
export const BAR_GROUP = `flex min-w-0 group-data-measuring/bar:min-w-max items-center gap-1 ${PHONE_GROUP}`
export const BAR_GROUP_END = `group/end ml-auto flex min-w-0 flex-none items-center gap-1 ${PHONE_GROUP}`
export const GROW = "flex-1"
export const cardIcon = (on = false): string =>
  `flex h-7 min-w-7 touch:min-h-11 touch:min-w-11 narrow:min-h-11 narrow:min-w-11 cursor-pointer items-center justify-center rounded-control px-1 narrow:first:-ml-1 has-[:disabled]:opacity-60 disabled:opacity-60 hover:bg-accent hover:text-foreground ${on ? "text-primary" : "text-muted-foreground"}`
export const cardKey = (): string =>
  "flex size-7 touch:size-11 narrow:size-11 flex-none cursor-pointer items-center justify-center rounded-icon bg-accent text-foreground hover:bg-selected disabled:opacity-60"

export const CHIP_WORD = "narrow:sr-only"

const CHIP_FLOOR = "min-w-8.5"

const CHIP_PRESS =
  "transition-[scale,background-color,color] duration-120 ease-snap active:scale-97 active:bg-accent active:text-foreground motion-reduce:transition-none motion-reduce:active:scale-none"

export const chipClass = (on = false): string =>
  `inline-flex min-w-0 max-w-[28ch] narrow:max-w-full ${CHIP_FLOOR} items-center gap-1 overflow-hidden rounded-control ${CHIP_PRESS} border-hairline px-3 py-1 text-ellipsis whitespace-nowrap touch:py-2 touch:min-h-11 narrow:min-h-11 narrow:text-meta hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground ${
    on ? `border-transparent ${chipTint("primary")}` : "border-transparent text-muted-foreground narrow:border-border"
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
export const POP = popClass(false)

export const ENGINE_MENU =
  "flex min-h-0 w-[42ch] max-w-full flex-col font-sans text-meta w-narrow:w-full w-narrow:text-body"
export const ENGINE_MENU_IN_DIALOG =
  "flex min-h-0 flex-col font-sans text-meta w-narrow:text-body [&>*]:px-0! [&>*>p]:bg-popover!"
export const WIDE_MENU = `${MENU} w-[52ch] max-w-full`
export const SUBMENU_DIM = `${DIM} inline-flex items-center gap-1`
export const MENU_NOTE = "max-w-[36ch] px-3 pb-1 text-meta text-muted-foreground w-narrow:max-w-none w-narrow:px-2"
export const CHIP_TEXT = `${CLIP} narrow:max-w-[13ch]`

export const FIELD = "flex flex-col gap-0.5 px-2 py-0.5"
export const BRANCHES = "min-w-[36ch] max-w-full w-narrow:min-w-0"
export const LATER = "flex flex-wrap items-center justify-end gap-1 px-2 py-2"
