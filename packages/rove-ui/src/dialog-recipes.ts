import { GROW } from "./grow"
import { FIELD_FRAME, FORM_HEIGHT } from "./recipes"

export const OVERLAY_BASE =
  "overlay fixed inset-0 z-20 grid justify-items-center [align-items:start] bg-(--scrim) pt-[12vh] motion-safe:animate-fade-in [&.is-leaving]:pointer-events-none [&.is-leaving]:animate-fade-out short:pt-3"
export const OVERLAY = `${OVERLAY_BASE} w-narrow:top-(--vvt,0px) w-narrow:bottom-auto w-narrow:h-(--vvh,100%) w-narrow:grid-cols-[minmax(0,1fr)] w-narrow:[align-items:end] w-narrow:pt-0`
export const dialogClass = (wide = false): string =>
  `dialog static m-0 flex max-h-[76vh] ${wide ? "w-[min(620px,calc(100vw-32px))]" : "w-[min(440px,calc(100vw-32px))]"} flex-col gap-3 rounded-md border-hairline border-border bg-popover px-5 py-4.5 text-inherit shadow-dialog focus:outline-none motion-safe:animate-rise-in [.is-leaving_&]:animate-sink-out w-narrow:motion-safe:animate-sheet-in w-narrow:[.is-leaving_&]:animate-sheet-out short:max-h-[calc(100dvh-24px)] short:px-4 short:py-3 w-narrow:relative w-narrow:max-h-[calc(var(--vvh,100dvh)-env(safe-area-inset-top)-12px)] w-narrow:w-full w-narrow:max-w-none w-narrow:rounded-b-none w-narrow:rounded-t-lg w-narrow:border-x-0 w-narrow:border-b-0 w-narrow:px-4 w-narrow:pt-5 w-narrow:pb-[calc(env(safe-area-inset-bottom)+12px)] keyboard:w-narrow:pb-3`
export const DIALOG_GRAB =
  "w-narrow:before:absolute w-narrow:before:top-2 w-narrow:before:left-1/2 w-narrow:before:h-1 w-narrow:before:w-9 w-narrow:before:-translate-x-1/2 w-narrow:before:rounded-full w-narrow:before:bg-border-strong w-narrow:before:content-['']"
export const DIALOG_HEAD = "flex items-center justify-between gap-3"
export const DIALOG_TITLE =
  "m-0 min-w-0 font-sans text-title leading-[1.4] font-semibold normal-nums text-foreground wrap-anywhere"
export const DIALOG_CLOSE =
  "grid size-6 place-items-center -my-1 mr-[-6px] ml-0 rounded-sm text-display leading-none text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:bg-secondary focus-visible:text-foreground touch:relative touch:after:absolute touch:after:-inset-2.5 touch:after:content-['']"
export const DIALOG_CLOSE_GLASS =
  "grid size-11 flex-none cursor-pointer place-items-center rounded-lg border-hairline border-[color-mix(in_srgb,var(--foreground)_12%,transparent)] bg-[color-mix(in_srgb,var(--secondary)_60%,transparent)] text-[22px] text-foreground backdrop-blur-md backdrop-saturate-150 [box-shadow:inset_0_1px_0_color-mix(in_srgb,white_14%,transparent),var(--shadow-popover)] transition-transform duration-120 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-none"
export const DIALOG_BODY =
  "dialog-body -m-0.5 flex min-h-0 flex-col gap-3 overflow-y-auto p-0.5 has-[>.actions:not(:focus-within)]:scroll-pb-16 [&_p]:m-0 [&>.actions]:sticky [&>.actions]:bottom-0 [&>.actions]:-mt-3 [&>.actions]:bg-popover [&>.actions]:shadow-[0_2px_0_var(--popover)] [&>.actions]:contain-layout [&>.actions]:pt-3 [&>.actions]:pb-0.5 [.dialog-body+div>&]:mt-3.5 in-data-pressed:flex-1 in-data-pressed:[&>.actions]:mt-auto! in-data-pressed:[&>.actions]:pt-0!"
export const LINK =
  "link text-primary hover:underline touch:relative touch:after:absolute touch:after:-inset-x-1.5 touch:after:-inset-y-3 touch:after:content-['']"
export const INPUT_FRAME = `${FIELD_FRAME} font-sans text-meta font-normal normal-nums`
export const INPUT = `${INPUT_FRAME} ${FORM_HEIGHT} w-full px-2.5 py-1.5`
export const ACTIONS =
  "actions flex items-center justify-end gap-3.5 w-narrow:grid w-narrow:auto-cols-fr w-narrow:grid-flow-col w-narrow:items-stretch w-narrow:gap-2.5 w-narrow:[&>:is(a,button)]:inline-flex w-narrow:[&>:is(a,button)]:min-h-11! w-narrow:[&>:is(a,button)]:items-center w-narrow:[&>:is(a,button)]:justify-center w-narrow:[&>:is(a,button)]:px-3.5 w-narrow:[&>:is(a,button)]:py-1.5 w-narrow:[&>:is(a,button)]:text-center w-narrow:[&>:is(a,button)]:text-body w-narrow:[&>.link]:rounded-sm w-narrow:[&>.link]:border-hairline w-narrow:[&>.link]:border-border w-narrow:[&>.link]:bg-secondary w-narrow:[&>.link]:text-foreground w-narrow:[&>.link]:no-underline! w-narrow:[&>.link]:active:scale-97 w-narrow:[&>.link]:motion-reduce:active:scale-none"
export const TEXTAREA = `${GROW} min-h-24 leading-[1.45] keyboard:transition-none`
export const CHOICES = "m-0 list-none p-0"
export const choiceRowClass = (selected: boolean): string =>
  `relative flex w-full items-center gap-2 rounded-sm px-2 py-0.75 text-left min-h-7 active:scale-97 motion-reduce:active:scale-none touch:min-h-10 narrow:min-h-13 ${selected ? "bg-selected" : "hover:bg-accent data-menu-open:bg-accent"}`
export const CHOICE_GLYPH = "flex w-[1ch] flex-none items-center justify-center font-mono text-primary"
export const CHOICE_TITLE = "row-title min-w-0 flex-1 truncate"
