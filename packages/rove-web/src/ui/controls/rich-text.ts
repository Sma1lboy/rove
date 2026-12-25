import { MD_CELL, MD_PRE } from "../chat/transcript.ts"

export const RICH = "relative flex min-h-0 min-w-0 flex-1 flex-col"

export const RICH_SCROLL =
  "min-h-0 flex-1 overflow-y-auto [overflow-anchor:none] overscroll-contain scroll-pt-[50px] px-7 pt-[50px] pb-24 font-sans text-body leading-[round(1.7em,1px)] tracking-[0.008em] @min-[560px]/doc:px-[50.5px] touch:px-4 touch:pt-16 data-finding:scroll-pt-[100px] data-finding:pt-[100px] touch:data-finding:scroll-pt-[128px] touch:data-finding:pt-[128px]"

export const RICH_TEXT =
  "relative mx-auto min-h-full max-w-[720px] whitespace-break-spaces [&_::selection]:bg-(--doc-selection) [&>:first-child]:mt-0! wrap-anywhere outline-none [font-variant-ligatures:none] caret-foreground select-text [&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-empty]:before:float-left [&_.is-empty]:before:h-0 [&_.is-empty]:before:text-subtle-foreground [&_.is-empty]:before:content-[attr(data-placeholder)] [&_.ProseMirror-selectednode]:outline-1 [&_.ProseMirror-selectednode]:outline-ring [&_.selectedCell]:bg-primary-soft [&_.ProseMirror-gapcursor]:relative [&_.ProseMirror-gapcursor]:block [&_.ProseMirror-gapcursor]:border-t [&_.ProseMirror-gapcursor]:border-foreground"

export const RICH_P = "my-[14px] [li_&]:my-0 [li_&+&]:mt-2 [td_&]:my-0 [th_&]:my-0 has-[>img[src]]:my-4"
export const RICH_H =
  "mt-7 mb-3 tracking-[0] leading-[1.3] font-semibold [h1&]:text-[2em] [h2&]:text-[1.5em] [h3&]:text-[1.25em] w-narrow:[h1&]:text-[1.6em] w-narrow:[h2&]:text-[1.35em]"
export const RICH_LIST =
  "my-[14px] pl-[1.58em] [&>li+li]:mt-2 [ul&]:list-none [ul&>li]:relative [ul&>li]:before:absolute [ul&>li]:before:top-[calc(0.85em-2.6px)] [ul&>li]:before:-left-[14.9px] [ul&>li]:before:size-[5.2px] [ul&>li]:before:rounded-full [ul&>li]:before:bg-foreground [ul&>li]:before:content-[''] [ul&>li[data-task]]:before:hidden [ol&]:list-decimal [ol&:has(>li:nth-child(100))]:pl-8 [ol&:has(>li:nth-child(1000))]:pl-10 [&_&]:mt-2 [&_&]:mb-0"
export const RICH_QUOTE = "my-[14px] border-l-2 border-border pl-3 text-muted-foreground"
export const RICH_RULE = "my-6 cursor-pointer border-0 border-t border-border"
export const RICH_CELL = `${MD_CELL} [th&]:whitespace-normal relative`
export const RICH_TABLE = "my-[14px] w-fit max-w-full border-collapse text-meta"
export const RICH_TABLE_BOX = "max-w-full overflow-x-auto"
export const RICH_CHIP = "rounded-xs bg-secondary px-1 font-mono text-meta text-muted-foreground"
export const RICH_PICTURE = "max-w-full rounded-[5px] align-top"
export const RICH_PICTURE_NAME = "rounded-xs border-hairline border-border bg-secondary px-1.5 py-0.5 text-meta"

export const RICH_CODE = "group/code relative my-[14px]"
export const RICH_PRE = `${MD_PRE} mb-0! whitespace-pre pt-7! pb-1! touch:pt-9! touch:pb-2!`
export const RICH_CODE_HEAD =
  "absolute inset-x-1 top-0.5 z-1 flex items-center justify-between gap-2 font-sans text-meta text-subtle-foreground select-none"
export const RICH_CODE_NAME = "truncate px-1.5 py-0.5 touch:px-2.5"
export const RICH_CODE_BUTTON =
  "cursor-pointer rounded-xs border-none bg-transparent px-1.5 py-0.5 font-sans text-meta text-subtle-foreground hover:bg-accent hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring touch:min-h-8 touch:px-2.5"
export const RICH_SOURCE = "my-[14px] rounded-sm border-hairline border-border border-dashed"
export const RICH_SOURCE_NOTE = "px-2.5 pt-1.5 font-sans text-meta text-subtle-foreground select-none"
export const RICH_SOURCE_TEXT =
  "m-0 overflow-x-auto px-2.5 py-1.5 font-mono text-meta leading-[1.45] whitespace-pre text-muted-foreground touch:whitespace-pre-wrap"

export const RICH_TASK = "relative list-none"
export const RICH_BOX =
  "absolute top-[0.2em] -left-[1.58em] grid size-4 cursor-pointer place-items-center rounded-sm border-hairline p-0 focus-visible:outline-1 focus-visible:outline-ring disabled:cursor-default touch:after:absolute touch:after:-inset-3 touch:after:content-['']"
export const RICH_BOX_OPEN = "border-border-strong bg-card text-transparent"
export const RICH_BOX_DONE = "border-primary bg-primary text-primary-foreground"
export const RICH_TICK = "size-3 fill-none stroke-current [stroke-width:1.8]"
export const RICH_TICK_PATH = "M3.5 8.5l3 3 6-7"

export const RICH_NOTED = "bg-primary-soft"
export const RICH_FOUND = "bg-primary-soft"
export const RICH_FOUND_HERE = "bg-primary-soft outline-1 outline-ring"

export const RICH_BAR =
  "order-last flex flex-none items-center justify-between border-t-hairline border-border bg-background px-[max(8px,calc((100%-480px)/2))] py-1 [&_svg]:flex-none"
export const RICH_BAR_WORDS = "flex min-w-0 flex-auto items-center justify-around motion-safe:animate-fade-in"
export const RICH_BAR_WORD = "max-[359px]:hidden"
export const RICH_TOOL_PHONE = "h-11! w-11! min-w-9 flex-initial!"
export const RICH_FIND =
  "absolute top-[46px] right-1.5 z-4 flex max-w-[calc(100%-12px)] items-center gap-0.5 rounded-lg border-hairline border-(--doc-edge) bg-(--doc-control) p-1 touch:top-16"
export const RICH_COUNT = "min-w-12 flex-none text-center font-sans text-meta text-subtle-foreground tabular-nums"

export const RICH_SLASH =
  "fixed top-0 left-0 z-30 flex max-h-[min(calc(var(--vvh,100dvh)*0.4),320px)] w-60 max-w-[calc(100vw-16px)] flex-col overflow-y-auto rounded-md border-hairline border-border-strong bg-popover p-1.5 font-sans text-meta shadow-popover motion-safe:animate-pop-in"
