export const popClass = (
  leaving = false,
  o: { readonly align?: "start" | "end"; readonly sans?: boolean; readonly tall?: boolean } = {},
): string =>
  `fixed top-0 left-0 z-30 flex w-max max-w-[min(52ch,calc(100vw-16px))] min-w-[min(34ch,calc(100vw-16px))] flex-col overflow-hidden rounded-md border-hairline border-border-strong bg-popover shadow-popover ${
    o.tall ? "max-h-[min(var(--pop-room,100vh),600px)]" : "max-h-[min(50vh,420px)]"
  } ${
    o.sans
      ? "font-sans text-body leading-[1.4]"
      : "font-sans text-meta leading-[1.5] font-normal not-italic normal-nums"
  } ${o.align === "end" ? "origin-bottom-right" : "origin-bottom-left"} ${
    leaving ? "pointer-events-none motion-safe:animate-pop-out" : "motion-safe:animate-pop-in"
  }`
export const MENU =
  "flex min-h-0 flex-col gap-1 overflow-x-hidden overflow-y-auto p-1.5 [outline:0] w-narrow:px-3 w-narrow:pt-1 w-narrow:pb-1"
export const ROWS = "flex min-h-0 flex-col overflow-x-hidden overflow-y-auto"
export const RULE = "mx-2 my-1 flex-none border-t border-t-border"
export const MENU_INPUT =
  "w-full rounded-none border-0 [border-bottom:var(--hairline)_solid_var(--line-faint,var(--border))] bg-transparent px-2 py-2 font-sans text-meta font-normal normal-nums text-foreground focus-visible:outline-none"
export const HEADING =
  "sticky top-0 z-1 m-0 font-sans text-meta font-medium normal-nums bg-popover px-2 pt-1.5 pb-0.5 text-left text-muted-foreground w-narrow:bg-card w-narrow:pt-1 w-narrow:pb-1.5 w-narrow:text-body w-narrow:font-semibold w-narrow:text-foreground"
export const rowClass = (o: { readonly cursor: boolean; readonly dim?: boolean }): string =>
  `flex w-full items-baseline gap-2 rounded-xs px-2 py-1 text-left transition-colors duration-120 motion-reduce:transition-none touch:py-2.5 w-narrow:min-h-11 w-narrow:items-center w-narrow:rounded-sm w-narrow:py-2 w-narrow:active:bg-accent disabled:cursor-default disabled:opacity-50 ${
    o.dim ? "text-subtle-foreground" : "text-foreground"
  } ${o.cursor ? "bg-accent" : ""}`
export const DIM = "ml-auto pl-3"
export const CHECK = `${DIM} flex-none text-primary`
export const CHECK_AFTER = "flex-none text-primary"
export const CLIP = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
export const CLIP_HEAD = `${CLIP} [direction:rtl]`
export const OPTION_TEXT = "flex min-w-0 flex-col"
export const OPTION_DETAIL = "max-w-[34ch] whitespace-normal text-meta text-muted-foreground"
export const NAME = "flex-none whitespace-nowrap"
export const EMPTY_NOTE = "mx-2 my-1"
export const GROUP = "mx-2 mt-2 mb-0.5"
export const HINT = "m-0 flex-none border-t-hairline border-t-border px-2 pt-1.5 pb-0.5"
