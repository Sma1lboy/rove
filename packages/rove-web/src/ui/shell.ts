/** Class recipes for the page shell: the app grid, the narrow bar, splits, terminal chrome, the key guide, palette and help. */

import { PRESS, SQUARE, glass } from "./glass.ts"

/** Faint hairline shared by the docked rail edge, the side panel's edge and its column dividers. */
export const PANE_HAIRLINE = {
  railRight: "rail-open:[border-right:var(--hairline)_solid_var(--line-faint)]",
  panelLeft: "wide:[border-left:var(--hairline)_solid_var(--line-faint)] panel-expanded:[border-left:0]",
  dividerBefore:
    "before:absolute before:inset-y-0 before:left-[calc(var(--divider)/2)] before:[border-left:var(--hairline)_solid_var(--line-faint)] before:content-[''] hover:before:border-l-line-active active:before:border-l-line-active",
} as const

/** Only the size, for lines outside a `.mono` element: they keep the line height they inherit. */
const META = "text-meta leading-[inherit]"
/** What the sheets' `font: <size> <family>` shorthand reset besides size and family. */
const FONT_RESET = "font-normal normal-nums"
/** A small control's invisible fingertip-sized hit area. */
const HIT = "touch:relative touch:after:absolute touch:after:content-['']"

export const APP_SHELL = "flex h-full flex-col"

/** `app` and its `is-*` states stay as hooks: the layout variants in tailwind.css read them. */
export const appClass = (o: {
  /** The side panel has a column of the grid. */
  panel: boolean
  expanded: boolean
  surface: string | null
  folded: boolean
  peek: boolean
  dragging: boolean
}): string =>
  [
    "app relative grid min-h-0 flex-1 grid-rows-[1fr_auto] transition-[grid-template-columns] duration-220 ease-snap motion-reduce:transition-none",
    o.surface
      ? `is-narrow narrow-${o.surface} grid-cols-[minmax(0,1fr)]`
      : o.panel
        ? "grid-cols-[var(--rail-w,minmax(220px,280px))_minmax(0,1fr)_minmax(0,var(--panel-w,33%))]"
        : "grid-cols-[var(--rail-w,minmax(220px,280px))_1fr]",
    o.expanded ? "is-panel-expanded" : "",
    o.folded ? "is-rail-folded" : "",
    o.peek ? "is-rail-peek" : "",
    o.dragging ? "is-dragging transition-none" : "",
  ].join(" ")

/** Folded, the page's left edge that brings the rail back. */
export const RAIL_PEEK_EDGE = "absolute inset-y-0 left-0 z-5 col-1 row-1 w-2.5"

/**
 * The rail's place in the page. Open, its contents keep the open width so folding slides them out; folded, it waits off
 * the left edge as a floating card that a hover slides in (Claude Desktop's folded sidebar).
 */
export const RAIL_FRAME = [
  "relative narrow-content:hidden narrow-back:col-1 narrow-back:row-1 touch:select-none touch:touch-callout-none",
  "wide:overflow-x-clip wide:pt-8.5 wide:[&>:not([data-grip])]:min-w-(--rail-open-w)",
  // Docked, a tone off the page, as Claude Desktop's sidebar: the regions part by colour, the hairline only just shows.
  `rail-open:bg-sidebar ${PANE_HAIRLINE.railRight}`,
  "rail-folded:absolute rail-folded:inset-y-1.5 rail-folded:left-1.5 rail-folded:z-6 rail-folded:col-1 rail-folded:row-1 rail-folded:box-border rail-folded:w-(--rail-open-w) rail-folded:-translate-x-[calc(100%+12px)] rail-folded:rounded-md rail-folded:border-hairline rail-folded:border-line rail-folded:bg-surface rail-folded:shadow-none rail-folded:transition-[translate] rail-folded:duration-200 rail-folded:ease-snap rail-folded:motion-reduce:transition-none rail-folded:[&>:not([data-grip])]:min-w-0",
  "rail-peek:translate-none rail-peek:shadow-dialog",
].join(" ")

/** Out of flow, the folded rail no longer claims column 1. Expanded, the panel spans the terminal's column, which keeps its size underneath. */
/**
 * Mid back swipe it rides the finger (`--back-x`) over the list. It pushes in from the right when it opens; the swipe
 * keeps the same animation, so springing back does not replay it.
 */
export const WORKSPACE_FRAME =
  "rail-folded:col-2 panel-expanded:invisible panel-expanded:col-2 narrow-sidebar:hidden narrow-content:motion-safe:animate-push-in narrow-back:motion-safe:animate-push-in narrow-back:z-1 narrow-back:col-1 narrow-back:translate-x-(--back-x) narrow-back:bg-paper narrow-back:shadow-dialog"
export const SIDE_PANEL_FRAME = `${PANE_HAIRLINE.panelLeft} rail-folded:col-3 panel-expanded:z-2 panel-expanded:col-[2/-1] panel-expanded:bg-paper panel-expanded:pl-2`

/** The rail head's chips: a fingertip target on touch. */
export const HEAD_CHIP = `${HIT} touch:after:-inset-x-1.5 touch:after:-inset-y-3`

/** The view button's glyph: the panel icons drawn at the phone's icon size. */
export const NARROW_VIEW_ICON =
  "size-5.5 fill-none stroke-current [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.2]"

export const HINT_BAR =
  "inline-flex shrink-0 items-baseline gap-3 whitespace-nowrap text-meta text-muted *:relative [&_.link:disabled]:cursor-default [&_.link:disabled]:opacity-50"

/** A chord's keycap badge; in the rail head it sits left of its chip, since the head clips anything hanging below. */
export const shortcutBadge = (head: boolean): string =>
  `shortcut-badge absolute top-1/2 z-8 -translate-y-1/2 cursor-pointer rounded-sm border-hairline border-accent bg-surface px-1.25 py-px text-meta text-accent ${head ? "right-full mr-1.5" : "right-1"}`

/** Split border styles (TUI `SplitStyle`): box frames every pane, line draws only the shared edge, rail a left bar, rule a top rule with the name riding it. */
export const SPLIT = "relative min-w-0 flex-1"
// Literal class names, so Tailwind finds them.
const EDGE = {
  left: ["[border-left:var(--hairline)_solid_var(--line)]", "[border-left:var(--hairline)_solid_var(--accent)]"],
  top: ["[border-top:var(--hairline)_solid_var(--line)]", "[border-top:var(--hairline)_solid_var(--accent)]"],
} as const
const edge = (side: "left" | "top", active: boolean): string => EDGE[side][active ? 1 : 0]
export const splitLeafClass = (style: string | null, o: { left: boolean; top: boolean; active: boolean }): string => {
  // `split-leaf` and `is-active` stay: pane-focus.ts finds the active pane by them.
  // A split pane's name sits in its top corner (except `rule`, where it rides the border): that row stays clear of output.
  const base = `split-leaf absolute box-border flex min-h-0 min-w-0 ${o.active ? "is-active" : ""} ${style !== null && style !== "rule" ? "pt-5" : ""}`
  const lit = o.active ? "border-accent" : ""
  if (style === "box")
    return `${base} rounded-[calc(var(--radius)-1px)] border-hairline ${o.active ? "border-accent" : "border-line"}`
  if (style === "line")
    return `${base} ${o.left ? edge("left", o.active) : ""} ${o.top ? edge("top", o.active) : ""} ${o.left || o.top ? lit : ""}`
  if (style === "rail") return `${base} ${edge("left", o.active)} ${lit} ${o.top ? "[--mt:6px]" : ""}`
  if (style === "rule") return `${base} ${edge("top", o.active)} ${lit} ${o.left ? "[--ml:8px]" : ""}`
  return base
}
/** The label takes the pointer so a right click on it opens the pane's menu; the terminal under the rest keeps its own. */
export const splitName = (rule: boolean, active: boolean): string =>
  `absolute right-2 z-3 bg-paper px-1 font-mono text-meta ${FONT_RESET} ${rule ? "-top-2" : "top-0.5"} ${active ? "text-accent" : "text-subtle"}`

/** Overlays on the terminal, anchored to `TERM_BODY` so the key row and composer under it never cover them. */
export const TERM_SCROLLED =
  "absolute right-2.5 bottom-2.5 z-4 flex gap-3 rounded-sm border-hairline border-line bg-inset px-2.5 py-1 text-meta"
/** The quote action over a terminal selection, opposite the scroll chips. */
export const TERM_QUOTE = "absolute top-2.5 right-2.5 z-4"

/** What a soft keyboard lacks; touch screens only. A narrower column keeps each label whole, then scrolls the row. */
/** One glass capsule holding the keys, each a thumb wide (44px) and 8px from the next; more than fit scroll sideways. A pixel of side padding: seven keys just fit a 375px screen. */
/** With the keyboard up the row gains a hide-keyboard key; no gap keeps all eight on a 360px screen (the caps are bare, so spacing reads the same). */
export const TERM_KEY_ROW = `mx-0.5 mb-1.5 keyboard:mb-0 hidden gap-2 keyboard:gap-0 overflow-x-auto scrollbar-none rounded-[14px] px-px py-0.5 touch:flex ${glass()}`
const KEY_LOOK = {
  off: "bg-transparent text-ink",
  on: "bg-accent-soft text-accent",
  /** `⋯` while Ctrl is latched behind it: accent dots and a small mark, not a filled block. */
  hint: "relative bg-transparent text-accent after:absolute after:top-2 after:right-2 after:size-1.5 after:rounded-full after:bg-accent after:content-['']",
} as const
export const termKey = (look: keyof typeof KEY_LOOK): string =>
  `h-11 min-w-11 touch-manipulation [flex:1_1_0] ${SQUARE} px-0.5 py-0 font-mono text-[15px] ${FONT_RESET} ${PRESS} active:bg-[color-mix(in_srgb,var(--ink)_14%,transparent)] ${KEY_LOOK[look]}`

/** The which-key map, beside the rail so the row it acts on and the foot's keycap badge stay in view. */
/** `prefix-guide` stays: leave.ts copies it into a ghost that sinks out, and prefix.tsx keeps clicks on it from cancelling the prefix. */
export const PREFIX_GUIDE =
  "prefix-guide fixed bottom-19 left-[calc(var(--rail-w,0px)+12px)] z-40 max-h-[60vh] w-[min(560px,calc(100vw-var(--rail-w,0px)-24px))] overflow-y-auto rounded-sm border-hairline border-line bg-surface px-3 py-2 text-meta shadow-popover motion-safe:animate-rise-in [&.is-leaving]:pointer-events-none [&.is-leaving]:animate-sink-out"
export const PREFIX_KEY = "min-w-[3ch] text-accent"
export const PREFIX_GUIDE_HEAD = "mb-1.5 flex justify-between gap-4"
export const PREFIX_GUIDE_BODY = "columns-[2_220px] gap-x-5"
export const PREFIX_GUIDE_GROUP = "mb-2 break-inside-avoid"
/** Picker rows grow by padding on touch, so baseline-aligned label and key stay aligned. */
export const PREFIX_GUIDE_ROW =
  "flex w-full gap-2.5 px-0 py-px text-left text-ink enabled:hover:bg-hover disabled:cursor-default touch:py-2.5"

/** No visible bars, as the rail: a long name ends in an ellipsis instead of scrolling sideways. */
export const PALETTE_LIST = "mx-0 my-2 overflow-x-hidden overflow-y-auto scrollbar-none"
export const paletteRow = (selected: boolean): string =>
  `flex w-full min-w-0 justify-between gap-4 rounded-sm px-1.5 py-0.75 text-left font-mono text-meta ${FONT_RESET} whitespace-pre text-ink touch:py-2.5 ${selected ? "is-selected bg-hover" : ""}`
export const PALETTE_NAME = "min-w-0 overflow-hidden text-ellipsis"
/** The search field: one faint rule under it, no box and no brighter edge on focus. */
export const PALETTE_INPUT =
  "w-full rounded-none border-0 [border-bottom:var(--hairline)_solid_var(--line)] bg-transparent px-1.5 py-2 font-mono text-meta font-normal normal-nums text-ink focus-visible:outline-none"

export const HELP_HEAD = "flex justify-between gap-4"
export const HELP_CORNER = `flex flex-col items-end ${META}`
export const HELP_SCROLL = "mt-2 max-h-[52vh] overflow-y-auto"
export const HELP_SECTION = "mb-2.5"
export const HELP_TITLE = "m-0 mb-1 font-sans text-meta font-bold normal-nums text-accent"
export const HELP_ROW = `flex gap-3 py-px ${META}`
export const HELP_CAP = "min-w-[14ch] text-ink"

/** The prefix HUD, bottom-left over the rail as the TUI's. */
export const PREFIX_HUD = `keys-only fixed bottom-[34px] left-[calc(var(--rail-w,0px)+12px)] z-40 min-w-55 rounded-sm border-hairline border-line bg-surface px-3 py-2 font-mono text-meta ${FONT_RESET} text-ink shadow-popover`
/** A HUD line rises in, then sinks out at `--hud-out`; one brought back after the guide only sinks. */
export const prefixHudLine = (back: boolean): string =>
  `mb-0.5 ${back ? "motion-safe:[animation:sink-out_140ms_ease-in_var(--hud-out,3860ms)_forwards]" : "motion-safe:[animation:rise-in_140ms_ease-out,sink-out_140ms_ease-in_var(--hud-out,3860ms)_forwards]"}`

/** The workspace's empty states. */
export const PLACEHOLDER = `m-auto font-mono text-meta ${FONT_RESET} text-subtle`
export const PLACEHOLDER_BOX = `${PLACEHOLDER} flex flex-col items-center gap-3 [&_p]:m-0`

/** The content column: the workspace's top bar over its pane (`workspace` stays: pane-focus.ts and commands.ts find it). */
/** `isolate`: the terminal's own layers (a leaving terminal's cover at z-6) stay under the folded rail floating over it. */
export const WORKSPACE = "workspace isolate row-1 flex min-h-0 min-w-0 flex-col gap-1.5 px-1 pt-2 pb-1 keyboard:pb-0"
/**
 * The pane is the page itself, as Claude Desktop's conversation: no visible frame, only the hairlines that part regions.
 * The border stays, transparent, for the working-flow ring to draw in.
 */
export const PANE =
  "flex min-h-0 flex-1 overflow-hidden rounded-md border-hairline border-transparent bg-paper narrow:rounded-none narrow:border-0"
/** The selected task is working: under the flow pref its border runs in the task's colour. */
export const PANE_WORKING =
  "working-flow:border-transparent working-flow:[background:linear-gradient(var(--paper),var(--paper))_0_0/100%_100%_padding-box,linear-gradient(90deg,var(--line),var(--task-ink,var(--focus)),var(--line),var(--task-ink,var(--focus)),var(--line))_0_0/300%_100%_border-box] working-flow:motion-safe:animate-flow-border"

export const TERM_PANE = "relative flex min-w-0 flex-1 flex-col"
/** The terminal and its overlays; the touch key row and the composer sit under it, outside. */
export const TERM_BODY = "relative flex min-h-0 min-w-0 flex-1 flex-col"
/** No padding: the fit addon sizes the grid from this box minus `.xterm`'s padding (tailwind.css), not its own. `term-host` stays for those xterm rules. */
export const TERM_HOST = "term-host relative min-h-0 min-w-0 flex-1 touch-none overflow-clip"
/** Kitty placeholder images, over xterm's canvas and under its decorations. */
export const TERM_IMAGES = "pointer-events-none absolute inset-0 z-5 h-full w-full"
/** The terminal's own box (term-pool.ts); a leaving one is held over its successor until that one has painted. */
export const TERM_BOX =
  "relative h-full [&.is-leaving]:pointer-events-none [&.is-leaving]:absolute [&.is-leaving]:inset-0 [&.is-leaving]:z-6"
/** A reattaching terminal's last screen, in the xterm's own grid metrics. */
export const TERM_SNAPSHOT =
  "pointer-events-none absolute inset-0 z-1 overflow-hidden [&_pre]:m-0 [&_pre>div>div]:overflow-hidden [&_pre>div>div]:[height:var(--row-h,1.15em)] [&_pre>div>div]:[line-height:var(--row-h,1.15em)]"
export const termNotice = (error: boolean): string =>
  `absolute right-2.5 bottom-2.5 z-5 flex max-w-[calc(100%-20px)] flex-wrap items-center gap-x-3 gap-y-1 rounded-sm border-hairline border-line bg-inset px-2.5 py-1.25 font-mono text-meta ${FONT_RESET} ${error ? "text-error" : "text-muted"} [&_.link:disabled]:pointer-events-none [&_.link:disabled]:opacity-60 [&_button]:whitespace-nowrap`

/** The link-state footer: shown only while the bridge is down. Its link grows its touch target down only, at most its 4px bottom padding. */
export const STATUS_BAR = `col-span-full touch:[&_.link]:after:inset-[-2px_-6px_-4px] flex min-w-0 items-center gap-2 [border-top:var(--hairline)_solid_var(--line)] bg-surface px-3 py-1 font-mono text-meta ${FONT_RESET} whitespace-nowrap text-muted`
export const connDot = (retrying: boolean): string => `size-1.5 rounded-full ${retrying ? "bg-warning" : "bg-subtle"}`

/** Usage in the rail's foot and at the top of Settings on a phone: a line per engine, the bars in one column. */
export const USAGE_LINES =
  "grid min-w-0 grid-cols-[auto_minmax(2rem,1fr)_auto] gap-x-2.5 gap-y-1 pt-2 pb-1 font-sans whitespace-nowrap text-meta text-subtle normal-nums"
export const USAGE_LINE = "col-span-3 grid cursor-pointer grid-cols-subgrid items-center text-left hover:text-ink"
/** Tone sits on the figure only, and only when it asks for attention: a healthy reading stays as quiet as its name. */
export const USAGE_TONE: Readonly<Record<string, string>> = {
  ok: "text-muted",
  warn: "text-warning",
  crit: "text-error",
}
const BAR_TONE: Readonly<Record<string, string>> = { ok: "text-success", warn: "text-warning", crit: "text-error" }
/** The window's fill as a thin line: green while healthy, the figure's tone once it asks for attention; the track is the same colour, faint. */
export const usageBar = (tone: string): string =>
  `relative h-0.75 overflow-hidden rounded-full bg-[color-mix(in_srgb,currentColor_18%,transparent)] after:absolute after:inset-y-0 after:left-0 after:w-(--fill) after:rounded-full after:bg-current after:content-[''] ${BAR_TONE[tone] ?? BAR_TONE.ok}`

/** On a phone it is the list's large title. */
export const WORDMARK =
  "font-mono text-title font-bold normal-nums tracking-[0.02em] whitespace-nowrap narrow:text-[22px]"
export const BRACKET = "text-accent"

/** The connect and login screens. */
export const CONNECT = "grid h-full place-items-center p-6"
export const CONNECT_CARD =
  "flex w-[min(460px,100%)] flex-col gap-3 rounded-md border-hairline border-line bg-surface p-6 [&_p]:m-0"

/** A task on another machine: the pane says where it lives. */
export const REMOTE_NOTICE = `flex flex-col gap-2 p-3.5 text-left font-sans text-meta ${FONT_RESET} leading-[1.5]`
