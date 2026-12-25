import { GROW } from "./grow"
import { FIELD_FRAME, FORM_HEIGHT } from "./recipes"

export const OVERLAY_BASE =
  "overlay fixed inset-0 z-20 grid justify-items-center [align-items:start] bg-(--scrim) pt-[12vh] motion-safe:animate-fade-in [&.is-leaving]:pointer-events-none [&.is-leaving]:animate-fade-out short:pt-3"
export const OVERLAY = `${OVERLAY_BASE} w-narrow:top-(--vvt,0px) w-narrow:bottom-auto w-narrow:h-(--vvh,100%) w-narrow:grid-cols-[minmax(0,1fr)] w-narrow:[align-items:end] w-narrow:pt-0`
export const dialogClass = (wide = false): string =>
  `dialog static m-0 flex max-h-[76vh] ${wide ? "w-[min(620px,calc(100vw-32px))]" : "w-[min(440px,calc(100vw-32px))]"} flex-col gap-4 rounded-overlay border-hairline border-border/60 bg-popover p-edge-6 text-inherit shadow-dialog focus:outline-none motion-safe:animate-rise-in [.is-leaving_&]:animate-sink-out w-narrow:motion-safe:animate-sheet-in w-narrow:[.is-leaving_&]:animate-sheet-out short:max-h-[calc(100dvh-24px)] short:gap-3 short:px-5 short:py-4 w-narrow:relative w-narrow:max-h-[calc(var(--vvh,100dvh)-env(safe-area-inset-top)-12px)] w-narrow:w-full w-narrow:max-w-none w-narrow:rounded-b-none w-narrow:rounded-t-overlay w-narrow:border-x-0 w-narrow:border-b-0 w-narrow:px-5 w-narrow:pt-6 w-narrow:pb-[calc(env(safe-area-inset-bottom)+12px)] keyboard:w-narrow:pb-3`
export const DIALOG_GRAB =
  "w-narrow:before:absolute w-narrow:before:top-2 w-narrow:before:left-1/2 w-narrow:before:h-1 w-narrow:before:w-9 w-narrow:before:-translate-x-1/2 w-narrow:before:rounded-full w-narrow:before:bg-border-strong/50 w-narrow:before:content-['']"
export const DIALOG_HEAD = "flex items-center justify-between gap-3 w-narrow:-mb-2"
export const DIALOG_TITLE =
  "m-0 min-w-0 font-sans text-display leading-[1.4] font-semibold w-narrow:text-title normal-nums text-foreground text-balance wrap-anywhere [text-box:trim-both_cap_alphabetic]"
export const DIALOG_CLOSE =
  "grid size-7 flex-none place-items-center -my-0.75 supports-[text-box:trim-both_cap_alphabetic]:-my-2 supports-[text-box:trim-both_cap_alphabetic]:-mr-2 rounded-control bg-control text-display leading-none text-subtle-foreground transition-[color,background-color,scale] duration-120 ease-out hover:bg-selected hover:text-foreground active:scale-92 motion-reduce:transition-none motion-reduce:active:scale-none focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring touch:relative touch:after:absolute touch:after:-inset-2.5 touch:after:content-['']"
export const DIALOG_CLOSE_GLASS =
  "grid size-11 flex-none cursor-pointer place-items-center rounded-control border-hairline border-[color-mix(in_srgb,var(--foreground)_12%,transparent)] bg-[color-mix(in_srgb,var(--control)_60%,transparent)] text-[22px] text-foreground backdrop-blur-md backdrop-saturate-150 [box-shadow:inset_0_1px_0_color-mix(in_srgb,white_14%,transparent),var(--shadow-popover)] transition-transform duration-120 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-none"
export const DIALOG_BODY =
  "dialog-body -m-0.5 flex min-h-0 flex-col gap-3 overflow-y-auto scrollbar-thin p-0.5 has-[>.actions:not(:focus-within)]:scroll-pb-18 [&_p]:m-0 [&>.actions]:sticky [&>.actions]:bottom-0 [&>.actions]:-mt-3 [&>.actions]:bg-[linear-gradient(to_bottom,transparent,var(--popover)_0.75rem)] [&>.actions]:shadow-[0_2px_0_var(--popover)] [&>.actions]:contain-layout [&>.actions]:pt-5 [&>.actions]:-mb-0.5 [&>.actions]:pb-0.5 [.dialog-body+div>&]:mt-4 in-data-pressed:flex-1 in-data-pressed:[&>.actions]:mt-auto! in-data-pressed:[&>.actions]:pt-2!"
export const LINK =
  "link text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] hover:underline touch:relative touch:after:absolute touch:after:-inset-x-1.5 touch:after:-inset-y-3 touch:after:content-['']"
export const INPUT_FRAME = `${FIELD_FRAME} aria-invalid:border-destructive! font-sans text-meta font-normal normal-nums`
export const INPUT = `${INPUT_FRAME} ${FORM_HEIGHT} w-full px-3 py-1`
export const ACTIONS =
  "actions flex flex-wrap items-center justify-end gap-2 [&>:is(a,button)]:min-h-8 [&>:is(a,button)]:px-4 [&>.link]:inline-flex [&>.link]:items-center [&>.link]:justify-center [&>.link]:rounded-control [&>.link]:border-hairline [&>.link]:border-transparent [&>.link]:bg-control [&>.link]:py-1 [&>.link]:font-sans [&>.link]:text-meta [&>.link]:font-medium [&>.link]:no-underline! [&>.link]:transition-[color,background-color,scale] [&>.link]:duration-120 [&>.link]:ease-out [&>.link]:hover:bg-selected [&>.link]:active:scale-97 [&>.link]:disabled:opacity-50 [&>.link]:motion-reduce:transition-none [&>.link]:motion-reduce:active:scale-none [&>.link:not(.text-destructive)]:text-foreground w-narrow:grid w-narrow:auto-cols-fr w-narrow:grid-flow-col w-narrow:items-stretch w-narrow:[&>:is(a,button)]:inline-flex w-narrow:[&>:is(a,button)]:min-h-11! w-narrow:[&>:is(a,button)]:items-center w-narrow:[&>:is(a,button)]:justify-center w-narrow:[&>:is(a,button)]:px-3 w-narrow:[&>:is(a,button)]:text-center w-narrow:[&>:is(a,button)]:text-body"
export const ACTIONS_STACK = "w-narrow:flex! w-narrow:flex-col-reverse"
export const TEXTAREA = `${GROW} min-h-24 rounded-overlay! py-2! leading-[1.45] keyboard:transition-none`
export const CHOICES = "m-0 flex list-none flex-col gap-0.5 p-0"
export const choiceRowClass = (selected: boolean, on = false): string =>
  `relative flex w-full items-center gap-2 rounded-item px-3 py-1 text-left font-medium min-h-8 transition-[background-color,scale] duration-120 ease-out motion-reduce:transition-none active:scale-97 motion-reduce:active:scale-none touch:min-h-10 narrow:min-h-13 ${on ? "bg-selected" : selected ? "bg-accent" : "hover:bg-accent data-menu-open:bg-accent"}`
export const CHOICE_GLYPH = "flex-none text-title leading-none text-primary"
export const CHOICE_TITLE = "row-title min-w-0 flex-1 truncate"
