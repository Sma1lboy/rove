import { chipTint } from "@sma1lboy/rove-ui/chip.tsx"
import { PRESS, SQUARE, glass } from "@sma1lboy/rove-ui/glass.ts"

export const PANE_HAIRLINE = {
  railRight: "rail-open:[border-right:var(--hairline)_solid_var(--line-faint)]",
  panelLeft: "wide:[border-left:var(--hairline)_solid_var(--line-faint)] panel-expanded:[border-left:0]",
  dividerBefore:
    "before:absolute before:inset-y-0 before:left-[calc(var(--divider)/2)] before:[border-left:var(--hairline)_solid_var(--line-faint)] before:content-[''] hover:before:border-l-border-strong active:before:border-l-border-strong",
} as const

const META = "text-meta leading-[inherit]"
const FONT_RESET = "font-normal normal-nums"
const HIT = "touch:relative touch:after:absolute touch:after:content-['']"

export const APP_SHELL = "flex h-full flex-col has-[>.app:first-child]:[--bar-top:env(safe-area-inset-top)]"

export const appClass = (o: {
  panel: boolean
  expanded: boolean
  surface: string | null
  folded: boolean
  peek: boolean
  dragging: boolean
  covered?: boolean
  tabs?: boolean
}): string =>
  [
    "app relative grid min-h-0 flex-1 grid-rows-[1fr_auto]",
    o.surface
      ? `is-narrow narrow-${o.surface} grid-cols-[minmax(0,1fr)]`
      : o.panel
        ? "is-panel-open grid-cols-[var(--rail-w,minmax(220px,280px))_minmax(0,1fr)_minmax(0,var(--panel-w,33%))]"
        : "grid-cols-[var(--rail-w,minmax(220px,280px))_1fr]",
    o.tabs
      ? "[--tabs-h:calc(--spacing(14)+env(safe-area-inset-bottom))] has-[>footer]:[--tabs-h:0px] keyboard:[--tabs-h:0px]"
      : "",
    o.expanded ? "is-panel-expanded transition-none" : "",
    o.folded ? "is-rail-folded" : "",
    o.peek ? "is-rail-peek" : "",
    o.dragging ? "is-dragging transition-none" : "",
    o.covered ? "is-covered" : "",
  ].join(" ")

export const RAIL_PEEK_EDGE = "absolute inset-y-0 left-0 z-5 col-1 row-1 w-2.5"

export const railFrame = (flushTop = false): string =>
  [
    "relative narrow-content:hidden narrow-back:isolate narrow-back:col-1 narrow-back:row-1 in-[.is-covered]:invisible touch:select-none touch:touch-callout-none",
    `wide:overflow-x-clip ${flushTop ? "in-[html[data-shell=mac-inset]]:wide:pt-8.5" : "wide:pt-9 touch:wide:pt-12"} wide:[&>:not([data-grip])]:min-w-(--rail-open-w)`,
    `rail-open:bg-sidebar ${PANE_HAIRLINE.railRight}`,
    "rail-folded:absolute rail-folded:inset-y-1.5 rail-folded:left-1.5 rail-folded:z-6 rail-folded:col-1 rail-folded:row-1 rail-folded:box-border rail-folded:w-(--rail-open-w) rail-folded:-translate-x-[calc(100%+12px)] rail-folded:rounded-overlay rail-folded:border-hairline rail-folded:border-border rail-folded:bg-popover rail-folded:shadow-none rail-folded:transition-[translate] rail-folded:duration-180 rail-folded:ease-snap rail-folded:motion-reduce:transition-none rail-folded:[&>:not([data-grip])]:min-w-0",
    "rail-peek:translate-none rail-peek:shadow-dialog",
  ].join(" ")

export const RAIL_FRAME = railFrame(false)

export const PAGE_CANVAS = "bg-background"
export const WORKSPACE_FRAME =
  "rail-folded:col-2 panel-expanded:invisible panel-expanded:col-2 narrow-sidebar:hidden narrow-content:motion-safe:animate-push-in narrow-back:motion-safe:animate-push-in narrow-back:z-1 narrow-back:col-1 narrow-back:translate-x-(--back-x) narrow-back:bg-background narrow-back:shadow-dialog"
export const SIDE_PANEL_FRAME = `${PANE_HAIRLINE.panelLeft} rail-folded:col-3 panel-expanded:z-2 panel-expanded:col-[2/-1] panel-expanded:bg-background panel-expanded:pl-2`

export const HEAD_CHIP = `${HIT} touch:after:-inset-x-1.5 touch:after:-inset-y-3`

export const HINT_BAR =
  "inline-flex shrink-0 items-baseline gap-3 whitespace-nowrap text-meta text-muted-foreground *:relative [&_.link:disabled]:cursor-default [&_.link:disabled]:opacity-50"

export const shortcutBadge = (head: boolean): string =>
  `shortcut-badge absolute top-1/2 z-8 -translate-y-1/2 cursor-pointer rounded-full border-hairline border-primary/40 bg-card px-2 py-px text-meta text-primary shadow-knob ${head ? "right-full mr-2" : "right-1"}`

export const SPLIT = "relative min-w-0 flex-1"
const EDGE = {
  left: ["[border-left:var(--hairline)_solid_var(--line)]", "[border-left:var(--hairline)_solid_var(--accent)]"],
  top: ["[border-top:var(--hairline)_solid_var(--line)]", "[border-top:var(--hairline)_solid_var(--accent)]"],
} as const
const edge = (side: "left" | "top", active: boolean): string => EDGE[side][active ? 1 : 0]
export const splitLeafClass = (style: string | null, o: { left: boolean; top: boolean; active: boolean }): string => {
  const base = `split-leaf absolute box-border flex min-h-0 min-w-0 ${o.active ? "is-active" : ""} ${style !== null && style !== "rule" ? "pt-5" : ""}`
  const lit = o.active ? "border-primary" : ""
  if (style === "box")
    return `${base} rounded-[calc(var(--radius)-1px)] border-hairline ${o.active ? "border-primary" : "border-border"}`
  if (style === "line")
    return `${base} ${o.left ? edge("left", o.active) : ""} ${o.top ? edge("top", o.active) : ""} ${o.left || o.top ? lit : ""}`
  if (style === "rail") return `${base} ${edge("left", o.active)} ${lit} ${o.top ? "[--mt:6px]" : ""}`
  if (style === "rule") return `${base} ${edge("top", o.active)} ${lit} ${o.left ? "[--ml:8px]" : ""}`
  return base
}
const ALERT_RING = {
  warning: "border-warning shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--warning)_45%,transparent)]",
  error: "border-destructive shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--error)_45%,transparent)]",
  accent: "border-primary shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_30%,transparent)]",
} as const
const ALERT_WASH = {
  warning: "bg-[color-mix(in_srgb,var(--warning)_11%,transparent)]",
  error: "bg-[color-mix(in_srgb,var(--error)_11%,transparent)]",
  accent: "bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]",
} as const
const ALERT_LABEL = {
  warning: "border-warning text-warning",
  error: "border-destructive text-destructive",
  accent: "border-primary text-primary",
} as const
export const splitAlertRing = (tone: keyof typeof ALERT_RING, boxStyle: boolean): string =>
  `pointer-events-none absolute inset-0 z-4 border-hairline motion-safe:animate-pane-flash ${boxStyle ? "rounded-[calc(var(--radius)-1px)]" : "rounded-xs"} ${ALERT_RING[tone]}`
export const splitAlertWash = (tone: keyof typeof ALERT_WASH, boxStyle: boolean): string =>
  `pointer-events-none absolute inset-0 z-3 motion-safe:animate-pane-wash motion-reduce:hidden ${boxStyle ? "rounded-[calc(var(--radius)-1px)]" : "rounded-xs"} ${ALERT_WASH[tone]}`
export const splitName = (rule: boolean, active: boolean, alert?: keyof typeof ALERT_LABEL): string =>
  `absolute right-2 z-5 inline-flex items-center gap-1 bg-background font-sans text-meta ${FONT_RESET} ${rule ? "-top-2" : alert ? "top-1.5" : "top-0.5"} ${alert ? `rounded-full border-hairline px-2 ${ALERT_LABEL[alert]}` : `px-1 ${active ? "text-primary" : "text-subtle-foreground"}`}`

export const TERM_SCROLLED =
  "absolute right-2.5 bottom-2.5 z-4 flex gap-3 rounded-control border-hairline border-border bg-secondary px-3 py-1 text-meta shadow-popover"
export const PILL_STACK =
  "pointer-events-none fixed bottom-6 left-1/2 z-50 flex w-[min(640px,calc(100vw-32px))] -translate-x-1/2 flex-col items-center gap-2"
export const PILL_HEARD =
  "flex max-h-[4.35em] w-fit max-w-full flex-col justify-end overflow-hidden rounded-overlay border-hairline border-border bg-popover/90 px-4 py-2 text-body leading-[1.45] shadow-dialog backdrop-blur-md motion-safe:animate-bubble-in"
export const PILL =
  "pointer-events-auto flex h-7.5 items-center gap-1 rounded-control border-hairline border-border bg-popover px-2 shadow-dialog motion-safe:animate-bubble-in"
export const PILL_SLOT = "flex min-w-0 flex-1 items-center gap-2 px-2"
export const PILL_HINT = "truncate text-meta text-subtle-foreground"
export const PILL_WAVE = "flex h-3.5 items-center gap-[2px] px-2 text-foreground"
export const PILL_BAR =
  "block h-full w-[2px] rounded-full bg-current transition-transform duration-120 ease-linear motion-reduce:transition-none"
export const TERM_QUOTE = "absolute top-2.5 right-2.5 z-4"

export const TERM_KEY_ROW = `term-keys mx-0.5 mb-2 keyboard:mb-0 hidden gap-2 narrow:gap-0 narrow:mb-0 narrow:h-[max(var(--tabs-h,0px),calc(--spacing(14)))] narrow:items-center keyboard:gap-0 overflow-x-auto scrollbar-none rounded-[min(var(--radius-control),1.5rem)] px-0.5 py-0.5 touch:flex ${glass()} narrow:[form[data-composer]:not([data-voice])+&]:shadow-none narrow:[form[data-composer]:not([data-voice])+&]:rounded-t-none narrow:[form[data-composer]:not([data-voice])+&]:border-t-0`
const KEY_LOOK = {
  off: "bg-transparent text-foreground",
  on: chipTint("primary"),
  hint: "relative bg-transparent text-primary after:absolute after:top-2 after:right-2 after:size-1.5 after:rounded-full after:bg-primary after:content-['']",
} as const
export const termKey = (look: keyof typeof KEY_LOOK): string =>
  `h-11 min-w-11 touch-manipulation [flex:1_1_0] ${SQUARE} px-0.5 py-0 font-mono text-meta ${FONT_RESET} ${PRESS} active:bg-[color-mix(in_srgb,var(--ink)_14%,transparent)] ${KEY_LOOK[look]}`

const PREFIX_CORNER =
  "absolute bottom-0 left-0 z-40 row-1 mx-3 my-2 max-w-[calc(100%-24px)] justify-self-start rail-open:col-end-2 rail-open:mb-19 hud-row:relative hud-row:col-span-full hud-row:row-2"

export const PREFIX_GUIDE = `prefix-guide ${PREFIX_CORNER} flex max-h-[min(38dvh,320px)] w-100 flex-col narrow:max-h-[28dvh] narrow:w-76 rounded-overlay border-hairline border-border bg-popover px-4 py-3 text-meta shadow-popover motion-safe:animate-rise-in [&.is-leaving]:pointer-events-none [&.is-leaving]:animate-sink-out`
export const PREFIX_KEY = "min-w-[3ch] text-primary"
export const PREFIX_GUIDE_HEAD = "mb-2 flex flex-wrap justify-between gap-x-2"
export const PREFIX_GUIDE_BODY =
  "overflow-y-auto overscroll-contain [overflow-wrap:anywhere] [&>div]:columns-[2_176px] [&>div]:gap-x-3"
export const PREFIX_GUIDE_GROUP = "mb-2 break-inside-avoid"
export const PREFIX_GUIDE_ROW =
  "flex w-full gap-2 px-0 py-px text-left text-foreground enabled:hover:bg-accent disabled:cursor-default touch:py-3"

export const PALETTE_LIST = "mx-0 my-2 overflow-x-hidden overflow-y-auto scrollbar-none"
export const FILE_LIST = `${PALETTE_LIST} max-h-[52vh] min-h-40`
export const paletteRow = (selected: boolean): string =>
  `flex w-full min-w-0 justify-between gap-4 rounded-item px-2 py-2 text-left font-sans text-body ${FONT_RESET} text-foreground touch:min-h-11 touch:items-center touch:py-3 ${selected ? "is-selected bg-accent" : ""}`
export const PALETTE_NAME = "min-w-0 truncate"
export const PALETTE_INPUT =
  "w-full rounded-none border-0 [border-bottom:var(--hairline)_solid_var(--line)] bg-transparent px-2 py-2 font-sans text-body font-normal normal-nums text-foreground focus-visible:outline-none"

export const HELP_HEAD = "flex justify-between gap-4"
export const HELP_CORNER = `flex flex-col items-end ${META}`
export const HELP_SCROLL = "mt-2 max-h-[52vh] overflow-y-auto"
export const HELP_SECTION = "mb-2"
export const HELP_TITLE = "m-0 mb-1 font-sans text-meta font-medium normal-nums text-muted-foreground"
export const HELP_ROW = `flex gap-3 py-px ${META}`
export const HELP_CAP = "min-w-[14ch] text-foreground"

export const PREFIX_HUD = `keys-only ${PREFIX_CORNER} w-fit rounded-overlay border-hairline border-border bg-popover px-4 py-2 font-mono text-meta ${FONT_RESET} text-foreground shadow-popover`
export const prefixHudLine = (back: boolean): string =>
  `mb-0.5 ${back ? "motion-safe:[animation:sink-out_140ms_ease-in_var(--hud-out,3860ms)_forwards]" : "motion-safe:[animation:rise-in_140ms_ease-out,sink-out_140ms_ease-in_var(--hud-out,3860ms)_forwards]"}`

export const PLACEHOLDER = `m-auto font-sans text-meta ${FONT_RESET} text-subtle-foreground`
export const PLACEHOLDER_BOX = `${PLACEHOLDER} flex flex-col items-center gap-3 [&_p]:m-0`

export const WORKSPACE =
  "workspace isolate row-1 flex min-h-0 min-w-0 flex-col gap-2 px-1 pt-2 pb-1 keyboard:pb-0 wide:has-[>.page]:p-0"
export const PANE =
  "relative flex min-h-0 flex-1 overflow-hidden border-hairline border-transparent bg-background narrow:border-0"
export const PANE_COVER = "absolute inset-0 z-10 flex bg-background"
export const DITHER_WAVE = "pointer-events-none absolute inset-0 z-20 size-full rounded-[inherit]"

export const TERM_PANE = "relative flex min-w-0 flex-1 flex-col"
export const TERM_BODY = "relative flex min-h-0 min-w-0 flex-1 flex-col"
export const TERM_HOST =
  "term-host relative min-h-0 min-w-0 flex-1 touch-none overflow-clip [&_textarea]:whitespace-pre!"
export const TERM_IMAGES = "pointer-events-none absolute inset-0 z-5 h-full w-full"
export const TERM_LINK_BAR = "pointer-events-none absolute z-4 h-px bg-primary opacity-90"
export const TERM_LINK_ANCHOR = "pointer-events-none absolute"
export const TERM_BOX =
  "relative h-full [&[data-term-ready='0']_.gespenst]:opacity-0 [&.is-leaving]:pointer-events-none [&.is-leaving]:absolute [&.is-leaving]:inset-0 [&.is-leaving]:z-6"
export const TERM_SNAPSHOT =
  "pointer-events-none absolute inset-0 z-1 overflow-hidden [&_pre]:m-0 [&_pre>div>div]:overflow-hidden [&_pre>div>div]:[height:var(--row-h,1.15em)] [&_pre>div>div]:[line-height:var(--row-h,1.15em)]"
export const termNotice = (error: boolean): string =>
  `absolute right-2.5 bottom-2.5 z-5 flex max-w-[calc(100%-20px)] flex-wrap items-center gap-x-3 gap-y-1 rounded-overlay border-hairline border-border bg-secondary px-4 py-2 font-sans text-meta shadow-popover ${FONT_RESET} ${error ? "text-destructive" : "text-muted-foreground"} [&_.link:disabled]:pointer-events-none [&_.link:disabled]:opacity-60 [&_button]:whitespace-nowrap`

export const INTERRUPTED_NOTICE = `narrow:min-h-13 narrow:rounded-panel narrow:outline-hairline narrow:outline-border/60 narrow:bg-panel narrow:px-4 narrow:text-body narrow:text-foreground narrow:[&_button]:min-h-11 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-item border-hairline border-border bg-secondary px-[calc(--spacing(2)-var(--hairline))] py-2 font-sans text-meta ${FONT_RESET} text-muted-foreground [&_button]:whitespace-nowrap`

export const UNSENT_WORDS = "m-0 line-clamp-6 max-w-[60ch] wrap-anywhere whitespace-pre-wrap text-foreground"
export const UNSENT_NOTICE = `${INTERRUPTED_NOTICE} narrow:pt-3`

export const STATUS_BAR = `col-span-full touch:[&_.link]:after:inset-[-2px_-6px_-4px] flex min-w-0 items-center gap-2 [border-top:var(--hairline)_solid_var(--line)] bg-card px-3 py-1 font-sans text-meta ${FONT_RESET} whitespace-nowrap text-muted-foreground`
export const connDot = (retrying: boolean): string =>
  `size-1.5 flex-none rounded-full ${retrying ? "bg-warning" : "bg-subtle-foreground"}`

export const USAGE_LINES =
  "grid min-w-0 grid-cols-[auto_minmax(2rem,1fr)_auto] gap-x-2 gap-y-1 pt-2 pb-1 font-sans whitespace-nowrap text-meta text-subtle-foreground normal-nums"
export const USAGE_LINE =
  "col-span-3 grid cursor-pointer grid-cols-subgrid items-center text-left hover:text-foreground touch:min-h-11"
export const USAGE_TONE: Readonly<Record<string, string>> = {
  ok: "text-muted-foreground",
  warn: "text-warning",
  crit: "text-destructive",
}
export const quotaPop = (leaving: boolean): string =>
  `fixed z-20 flex max-h-[min(30rem,72vh)] w-[min(23.5rem,calc(100vw-1rem))] origin-bottom-left flex-col overflow-hidden rounded-overlay border-hairline border-border bg-popover font-sans text-meta text-muted-foreground normal-nums shadow-popover ${
    leaving ? "pointer-events-none motion-safe:animate-pop-out" : "motion-safe:animate-pop-in"
  }`
export const QUOTA_POP_BODY = "flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2 pb-2"
export const QUOTA_POP_FOOT = "flex-none px-2 pt-1 pb-2"
export const QUOTA_GROUP = "flex flex-col gap-2"
export const QUOTA_GROUP_HEAD = "flex items-baseline justify-between gap-2 px-0.5 font-semibold text-foreground"
export const QUOTA_TAG = "font-normal whitespace-nowrap text-subtle-foreground"
export const QUOTA_LIVE = "text-success"
export const quotaAccount = (active: boolean): string =>
  `flex flex-col gap-1 rounded-item border-hairline px-2 py-2 ${active ? "border-border-strong/75 bg-card" : "border-border/60 bg-card/55"}`
export const QUOTA_ACCOUNT_HEAD = "flex min-w-0 items-baseline gap-2"
export const QUOTA_ACCOUNT_NAME = "min-w-0 flex-1 truncate"
export const QUOTA_ACCOUNT_LIVE = "text-foreground"
export const quotaMask = (masked: boolean): string =>
  `transition-[filter,opacity] duration-180 ease-snap motion-reduce:transition-none ${masked ? "blur-[5px] opacity-85 select-none" : ""}`
const QUOTA_WINDOWS_BASE = "grid items-center gap-x-2 gap-y-1 whitespace-nowrap text-subtle-foreground"
export const quotaWindows = (dated: boolean): string =>
  `${QUOTA_WINDOWS_BASE} ${dated ? "grid-cols-[minmax(4rem,auto)_minmax(2rem,1fr)_2.75rem_minmax(5.5rem,auto)]" : "grid-cols-[minmax(4rem,auto)_minmax(2rem,1fr)_2.75rem]"}`
export const QUOTA_WINDOW = "col-span-full grid grid-cols-subgrid items-center"
export const QUOTA_RESET = "text-right"
export const QUOTA_FIGURE = "text-right"

const BAR_TONE: Readonly<Record<string, string>> = {
  ok: "text-success",
  warn: "text-warning",
  crit: "text-destructive",
}
export const usageBar = (tone: string): string =>
  `relative h-0.75 overflow-hidden rounded-full bg-[color-mix(in_srgb,currentColor_18%,transparent)] after:absolute after:inset-y-0 after:left-0 after:w-(--fill) after:rounded-full after:bg-current after:content-[''] after:transition-[width] after:duration-300 after:ease-snap motion-reduce:after:transition-none ${BAR_TONE[tone] ?? BAR_TONE.ok}`

export const WORDMARK =
  "font-mono text-title font-bold normal-nums tracking-[0.02em] whitespace-nowrap narrow:text-[22px]"
export const BRACKET = "text-primary"

export const CONNECT = "grid h-full place-items-center bg-canvas p-6"
export const CONNECT_CARD =
  "flex w-[min(460px,100%)] flex-col gap-3 rounded-panel outline-hairline outline-border bg-panel p-6 [&_p]:m-0"

export const REMOTE_NOTICE = `flex w-full max-w-lg flex-col gap-2 p-4 text-left font-sans text-meta ${FONT_RESET} leading-[1.5]`
export const CHAT_MAIN = "flex min-h-0 min-w-0 flex-1"
export const TERM_UNDER_CHAT = "invisible absolute inset-0 flex"
export const PHONE_BOT_MAIN =
  "-mt-[env(safe-area-inset-top)] pt-0! [--chat-top:calc(env(safe-area-inset-top)+--spacing(24))]"
export const PHONE_BOT_TOP =
  "pointer-events-none absolute inset-x-1 top-0 z-20 pt-[calc(env(safe-area-inset-top)+--spacing(2))] [&_a]:pointer-events-auto [&_button]:pointer-events-auto [&_[data-refresh-rove]]:bg-popover [&_[data-refresh-rove]]:shadow-popover"
export const SESSION_FRAME =
  "wide:[--head-room:--spacing(8)] touch:wide:[--head-room:--spacing(11)] wide:has-[>div>nav]:[--head-room:0px] wide:has-[>[data-pinned-space]]:[--head-room:0px]"
export const UNDER_HEAD = "pt-(--head-room,0px)"
export const RAIL_SPACE = "[--rail-tools-width:100px] touch:[--rail-tools-width:136px]"
export const HEAD_ROW = `contents ${RAIL_SPACE} has-[>nav]:flex has-[>nav]:min-w-0 has-[>nav]:items-start [&>nav]:flex-1 rail-folded:[&>nav]:pl-[calc(var(--rail-tools-width)+var(--shell-inset-left,0px))]`
export const HEAD_FLOAT =
  "absolute top-2 right-1 panel-closed:right-[calc(--spacing(1)+var(--shell-inset-right,0px))] z-20 rounded-icon bg-background has-[+nav]:static has-[+nav]:order-1 has-[+nav]:flex-none has-[+nav]:panel-closed:mr-[var(--shell-inset-right,0px)]"
