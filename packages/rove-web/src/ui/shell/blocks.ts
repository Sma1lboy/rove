export const BLOCK_HEAD_PX = 34

export const BLOCKS_FRAME = "gap-0! bg-sidebar px-2! pt-1! pb-2!"

export const BLOCKS =
  "relative min-h-0 min-w-0 flex-1 [&.is-busy_iframe]:pointer-events-none [&.is-busy_webview]:pointer-events-none [&.is-busy]:select-none"

export const BLOCK_HEAD =
  "absolute flex min-w-0 items-center gap-0.5 pr-0.5 pl-1 font-sans text-meta [--rail-tools-width:100px] touch:[--rail-tools-width:136px] rail-folded:data-lead:pl-[calc(var(--rail-tools-width)+var(--shell-inset-left,0px))] data-trail:pr-[calc(--spacing(0.5)+var(--shell-inset-right,0px))]"

export const BLOCK_CARD = "rounded-overlay border-hairline border-border bg-background"

export const blockBodyClass = (shown: boolean, side: boolean): string =>
  `${side ? "side-panel " : ""}absolute min-h-0 min-w-0 flex-col overflow-hidden ${BLOCK_CARD} has-[[data-shooting]]:rounded-none ${
    shown ? "z-1 flex" : side ? "hidden" : "pointer-events-none invisible z-0 flex"
  }`

export const BLOCK_WAVE = "pointer-events-none absolute z-3 overflow-hidden rounded-overlay empty:hidden"

export const BLOCK_TERM = "flex min-h-0 min-w-0 flex-1 pt-2 pl-2.5"

export const BLOCK_PAGE = "flex min-h-0 min-w-0 flex-1 flex-col pt-1.5 [&_form]:px-1 [&>*]:gap-1.5"

export const BLOCK_VIEW = "flex min-h-0 min-w-0 flex-1 flex-col px-1.5 pt-1.5"

export const BLOCK_BAR = "flex min-h-8 min-w-0 flex-none items-center gap-0.5 px-2 pt-1 empty:hidden"

export const BLOCK_TABS = "scrollbar-none flex min-w-0 flex-initial items-center gap-0.5 overflow-x-auto"

export const blockTabClass = (o: { active: boolean; focused: boolean; lifted: boolean }): string =>
  `group/btab relative flex h-7 w-44 cursor-pointer items-center gap-1.5 rounded-control border-hairline pr-1 pl-2 transition-[color,background-color,border-color,opacity] duration-120 ease-out motion-reduce:transition-none ${
    o.active
      ? o.focused
        ? "min-w-26 border-border bg-background text-foreground"
        : "min-w-26 border-transparent bg-accent/60 text-muted-foreground hover:text-foreground"
      : "min-w-18 shrink-[2] border-transparent text-muted-foreground hover:bg-accent hover:text-foreground"
  } ${o.lifted ? "opacity-35" : ""}`

export const BLOCK_TAB_LABEL =
  "h-4 min-w-0 flex-1 overflow-hidden border-none bg-transparent p-0 text-left leading-4 whitespace-nowrap text-inherit [font-family:inherit] [font-size:inherit] [font-weight:inherit] [mask-image:linear-gradient(to_right,#000_calc(100%-12px),transparent)]"

export const BLOCK_TAB_LABEL_OVER =
  "group-hover/btab:[mask-image:linear-gradient(to_right,#000_calc(100%-30px),transparent_calc(100%-18px))]"

export const blockTabCloseClass = (active: boolean): string =>
  `grid size-4 flex-none cursor-pointer place-items-center rounded-icon border-none bg-transparent p-0 font-mono text-title leading-none text-subtle-foreground hover:bg-accent hover:text-foreground ${
    active
      ? ""
      : "absolute top-1/2 right-1 -translate-y-1/2 opacity-0 group-hover/btab:opacity-100 focus-visible:opacity-100"
  }`

export const BLOCK_HEAD_END = "ml-auto flex flex-none items-center gap-0.5 pl-1"

export const BLOCK_CHIP =
  "flex h-7 max-w-44 items-center gap-1.5 rounded-control border-hairline border-border-strong bg-popover pr-2.5 pl-2 font-sans text-meta text-foreground shadow-popover"

export const blockDividerClass = (row: boolean): string =>
  `group/bdiv absolute z-2 touch-none ${row ? "cursor-col-resize" : "cursor-row-resize"} after:absolute after:rounded-full after:bg-border-strong after:opacity-0 after:transition-opacity after:duration-120 after:content-[''] hover:after:opacity-100 focus-visible:outline-none focus-visible:after:bg-ring focus-visible:after:opacity-100 active:after:opacity-100 ${
    row
      ? "after:inset-y-3 after:left-1/2 after:w-0.5 after:-translate-x-1/2"
      : "after:inset-x-3 after:top-1/2 after:h-0.5 after:-translate-y-1/2"
  }`

export const BLOCK_DROP =
  "pointer-events-none absolute z-5 rounded-overlay border-hairline border-primary/60 bg-sidebar/75 transition-[left,top,width,height] after:absolute after:inset-0 after:rounded-[inherit] after:bg-primary-soft after:content-[''] duration-120 ease-out motion-reduce:transition-none motion-safe:animate-fade-in"

export const BLOCK_DROP_TAB = "absolute top-[3px] left-1 h-7 w-44 max-w-[calc(100%-8px)] rounded-control bg-primary/20"

export const BLOCK_DROP_MARK = "pointer-events-none absolute z-6 w-0.5 rounded-full bg-primary"
