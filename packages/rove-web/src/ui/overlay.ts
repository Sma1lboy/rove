export const OVERLAY_BASE =
  "overlay fixed inset-0 z-20 grid justify-items-center [align-items:start] bg-(--scrim) pt-[12vh] motion-safe:animate-fade-in [&.is-leaving]:pointer-events-none [&.is-leaving]:animate-fade-out short:pt-3"
export const OVERLAY = `${OVERLAY_BASE} w-narrow:bottom-auto w-narrow:h-(--vvh,100%) w-narrow:[align-items:end] w-narrow:pt-3 w-narrow:pb-(--dialog-lift,18vh) keyboard:[--dialog-lift:12px]`

export const dialogClass = (wide = false): string =>
  `dialog static m-0 flex max-h-[76vh] ${wide ? "w-[min(620px,calc(100vw-32px))]" : "w-[min(440px,calc(100vw-32px))]"} flex-col gap-3 rounded-md border-hairline border-border bg-popover px-5 py-4.5 text-inherit shadow-dialog focus:outline-none motion-safe:animate-rise-in [.is-leaving_&]:animate-sink-out w-narrow:motion-safe:animate-sheet-in w-narrow:[.is-leaving_&]:animate-sheet-out short:max-h-[calc(100dvh-24px)] short:px-4 short:py-3 keyboard:max-h-[calc(var(--vvh,100dvh)-24px)]`

export const DIALOG_HEAD = "flex items-center justify-between gap-3"

export const DIALOG_TITLE =
  "m-0 min-w-0 font-sans text-title leading-[1.4] font-semibold normal-nums text-foreground wrap-anywhere"

export const DIALOG_CLOSE =
  "grid size-6 place-items-center -my-1 mr-[-6px] ml-0 rounded-sm text-display leading-none text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:bg-secondary focus-visible:text-foreground touch:relative touch:after:absolute touch:after:-inset-2.5 touch:after:content-['']"

export const DIALOG_BODY =
  "dialog-body -m-0.5 flex min-h-0 flex-col gap-3 overflow-y-auto p-0.5 [&_p]:m-0 [&>.actions]:sticky [&>.actions]:-bottom-0.5 [&>.actions]:-mt-3 [&>.actions]:bg-popover [&>.actions]:pt-3 [&>.actions]:pb-0.5 [.dialog-body+div>&]:mt-3.5"

export const menuClass = (sub = false): string =>
  `menu fixed z-30 flex max-h-[calc(100vh-16px)] ${sub ? "min-w-40" : "min-w-50"} origin-top-left flex-col overflow-y-auto rounded-md border-hairline border-border bg-popover p-1 shadow-popover motion-safe:animate-menu-in [&.is-leaving]:pointer-events-none [&.is-leaving]:animate-sink-out`

export const menuItemClass = (s: { selected?: boolean; open?: boolean; danger?: boolean }): string =>
  `flex items-baseline justify-between gap-6 rounded-[calc(var(--radius)-4px)] px-2.5 py-1.25 text-left text-body leading-[inherit] focus-visible:outline-none touch:py-2.5 ${
    s.danger && s.selected ? "bg-destructive text-background" : s.selected || s.open ? "bg-accent" : ""
  } ${s.danger && !s.selected ? "text-destructive" : ""} ${s.selected ? "forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-[Highlight] forced-colors:outline-solid" : ""}`

const MENU_META = "font-mono text-meta normal-nums"
export const menuKeyClass = (s: { selected?: boolean; danger?: boolean }): string =>
  `${MENU_META} ${s.danger && s.selected ? "text-inherit" : s.selected ? "text-muted-foreground" : "text-subtle-foreground"} touch:hidden!`
export const menuChevronClass = (lit: boolean): string =>
  `${MENU_META} ${lit ? "text-foreground" : "text-subtle-foreground"}`
export const MENU_CHECK = `${MENU_META} text-primary`

export const MENU_SEP = "-mx-1 my-1 h-px flex-none border-none bg-border"

export const INBOX_HINTS = "text-subtle-foreground"
export const INBOX_HINTS_ROW = "flex items-baseline justify-between gap-3 px-2"
export const INBOX_KICKER = "mt-1 px-2"
export const INBOX_CARDS = "m-0 flex list-none flex-col gap-0.5 p-0"
export const INBOX_LINE = "flex min-w-0 items-baseline gap-2.5"
export const INBOX_BADGE = "flex-none font-mono text-meta font-normal normal-nums"
export const INBOX_AGE = `${INBOX_BADGE} min-w-19 text-right text-subtle-foreground`
export const INBOX_AGE_YIELDS = "group-hover/card:invisible group-focus-within/card:invisible"
export const INBOX_TEXT = "flex min-w-0 flex-1 flex-col gap-0.5"
export const INBOX_LABEL = "row-title truncate leading-4.5"
export const INBOX_SUB = "truncate font-mono text-meta leading-4 font-normal normal-nums text-subtle-foreground"
export const INBOX_CARD = "group/card relative flex"
export const INBOX_CARD_MAIN = "min-w-0 flex-1"
export const INBOX_ACTIONS = "absolute inset-y-0 right-2 flex items-center gap-0.5"
export const INBOX_ACTIONS_REST = "invisible group-hover/card:visible group-focus-within/card:visible"
export const INBOX_CHIP = "font-mono hover:text-primary"
