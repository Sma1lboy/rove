import { FIELD_FRAME, FORM_HEIGHT } from "./recipes"

export const SURFACE = "rounded-overlay border-hairline border-border/60 bg-popover shadow-popover"
export const RULE = "mx-2.5 my-1 h-(--hairline) flex-none border-none bg-border"

export const popClass = (
  leaving = false,
  o: { readonly align?: "start" | "end"; readonly below?: boolean; readonly sans?: boolean } = {},
): string =>
  `fixed top-0 left-0 z-30 flex max-h-[min(50vh,420px)] w-max max-w-[min(52ch,calc(100vw-16px))] min-w-[min(34ch,calc(100vw-16px))] flex-col overflow-hidden ${SURFACE} ${
    o.sans
      ? "font-sans text-body leading-[1.4]"
      : "font-sans text-meta leading-[1.5] font-normal not-italic normal-nums"
  } ${
    o.below
      ? o.align === "end"
        ? "origin-top-right"
        : "origin-top-left"
      : o.align === "end"
        ? "origin-bottom-right"
        : "origin-bottom-left"
  } ${leaving ? "pointer-events-none motion-safe:animate-pop-out" : "motion-safe:animate-pop-in"}`
export const MENU =
  "flex min-h-0 flex-col gap-0.5 overflow-x-hidden overflow-y-auto p-1.5 [outline:0] w-narrow:px-3 w-narrow:pt-1 w-narrow:pb-1"
export const ROWS = "flex min-h-0 flex-col gap-0.5 overflow-x-hidden overflow-y-auto"
export const MENU_INPUT = `${FIELD_FRAME} ${FORM_HEIGHT} mb-1 w-full flex-none px-2.5 py-1.5 w-narrow:px-3.5 font-sans text-body font-normal normal-nums`
export const HEADING =
  "sticky top-0 z-1 m-0 bg-popover px-2.5 pt-1.5 pb-1 text-left font-sans text-meta leading-[1.4] font-medium normal-nums text-muted-foreground w-narrow:px-2 w-narrow:pt-1 w-narrow:pb-1.5 w-narrow:text-body w-narrow:font-semibold w-narrow:text-foreground"
export const ROW =
  "flex min-h-8 w-full flex-none items-center gap-2 rounded-item px-2.5 py-1.5 text-left font-sans text-body leading-[1.4] font-medium normal-nums touch:min-h-10 w-narrow:min-h-11 w-narrow:px-2 w-narrow:py-2"
export const rowClass = (o: { readonly cursor: boolean; readonly dim?: boolean; readonly on?: boolean }): string =>
  `${ROW} transition-colors duration-120 motion-reduce:transition-none w-narrow:active:bg-accent disabled:cursor-default disabled:opacity-50 ${
    o.dim ? "text-subtle-foreground" : "text-foreground"
  } ${o.on ? "bg-selected" : o.cursor ? "bg-accent" : ""}`
export const DIM = "ml-auto pl-3 font-normal"
export const QUIET =
  "text-muted-foreground in-[.bg-selected]:text-[color-mix(in_oklab,var(--muted-foreground)_85%,var(--foreground))]"
export const CHECK_AFTER = "flex-none text-title leading-none text-primary"
export const CHECK = `ml-auto pl-3 ${CHECK_AFTER}`
export const CLIP = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
export const CLIP_HEAD = `${CLIP} [direction:rtl]`
export const OPTION_TEXT = "flex min-w-0 flex-col"
export const OPTION_DETAIL = `max-w-[34ch] whitespace-normal text-meta font-normal ${QUIET}`
export const NAME = "flex-none whitespace-nowrap"
export const EMPTY_NOTE = "mx-2.5 my-1.5"
export const GROUP = "mx-2.5 mt-2 mb-1 font-medium"
export const HINT = "m-0 flex-none border-t-hairline border-t-border px-2.5 pt-2 pb-1"
