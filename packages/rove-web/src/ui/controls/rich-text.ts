import { MD_CELL, MD_H, MD_PRE, MD_QUOTE, MD_RULE } from "../chat/transcript.ts"

export const RICH = "relative flex min-h-0 min-w-0 flex-1 flex-col"

export const RICH_SCROLL =
  "min-h-0 flex-1 overflow-y-auto [overflow-anchor:none] overscroll-contain px-3 pt-1 pb-24 font-sans text-body leading-[1.6]"

export const RICH_TEXT =
  "relative min-h-full max-w-[80ch] whitespace-break-spaces wrap-anywhere outline-none [font-variant-ligatures:none] caret-foreground select-text [&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-empty]:before:float-left [&_.is-empty]:before:h-0 [&_.is-empty]:before:text-subtle-foreground [&_.is-empty]:before:content-[attr(data-placeholder)] [&_.ProseMirror-selectednode]:outline-1 [&_.ProseMirror-selectednode]:outline-ring [&_.selectedCell]:bg-primary-soft [&_.ProseMirror-gapcursor]:relative [&_.ProseMirror-gapcursor]:block [&_.ProseMirror-gapcursor]:border-t [&_.ProseMirror-gapcursor]:border-foreground"

export const RICH_P = "m-0 mb-2 last:mb-0 [li_&]:mb-0.5"
export const RICH_H = `${MD_H} [h1&]:text-display [h2&]:text-title w-narrow:[h1&]:text-title w-narrow:[h2&]:text-body`
export const RICH_LIST =
  "m-0 mb-2 pl-5.5 last:mb-0 [&>li+li]:mt-0.5 [ul&]:list-disc [ol&]:list-decimal [ol&:has(>li:nth-child(100))]:pl-8 [ol&:has(>li:nth-child(1000))]:pl-10 [&_&]:mb-0"
export const RICH_QUOTE = MD_QUOTE
export const RICH_RULE = `${MD_RULE} cursor-pointer`
export const RICH_CELL = `${MD_CELL} [th&]:whitespace-normal relative`
export const RICH_TABLE = "mb-2 w-fit max-w-full border-collapse text-meta"
export const RICH_TABLE_BOX = "max-w-full overflow-x-auto"
export const RICH_CHIP = "rounded-xs bg-secondary px-1 font-mono text-meta text-muted-foreground"
export const RICH_PICTURE = "max-w-full rounded-sm"
export const RICH_PICTURE_NAME = "rounded-xs border-hairline border-border bg-secondary px-1.5 py-0.5 text-meta"

export const RICH_CODE = "group/code relative mb-2 last:mb-0"
export const RICH_PRE = `${MD_PRE} mb-0! whitespace-pre pt-7! pb-1! touch:pt-9! touch:pb-2!`
export const RICH_CODE_HEAD =
  "absolute inset-x-1 top-0.5 z-1 flex items-center justify-between gap-2 font-sans text-meta text-subtle-foreground select-none"
export const RICH_CODE_BUTTON =
  "cursor-pointer rounded-xs border-none bg-transparent px-1.5 py-0.5 font-sans text-meta text-subtle-foreground hover:bg-accent hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring touch:min-h-8 touch:px-2.5"
export const RICH_SOURCE = "mb-2 rounded-sm border-hairline border-border border-dashed last:mb-0"
export const RICH_SOURCE_NOTE = "px-2.5 pt-1.5 font-sans text-meta text-subtle-foreground select-none"
export const RICH_SOURCE_TEXT =
  "m-0 overflow-x-auto px-2.5 py-1.5 font-mono text-meta leading-[1.45] whitespace-pre text-muted-foreground touch:whitespace-pre-wrap"

export const RICH_TASK = "relative list-none"
export const RICH_BOX =
  "absolute top-[0.2em] -left-5.5 grid size-4 cursor-pointer place-items-center rounded-sm border-hairline border-border-strong bg-card p-0 text-transparent aria-checked:border-primary aria-checked:bg-primary aria-checked:text-primary-foreground focus-visible:outline-1 focus-visible:outline-ring disabled:cursor-default touch:after:absolute touch:after:-inset-3 touch:after:content-['']"

export const RICH_NOTED = "bg-primary-soft"
export const RICH_FOUND = "bg-primary-soft"
export const RICH_FOUND_HERE = "bg-primary-soft outline-1 outline-ring"

export const RICH_BAR =
  "flex flex-none flex-wrap items-center gap-x-3 gap-y-0.5 px-2 w-narrow:flex-nowrap w-narrow:justify-between w-narrow:gap-x-0 py-0.5 w-narrow:order-last w-narrow:border-t-hairline w-narrow:border-border w-narrow:bg-background w-narrow:py-1 [&_svg]:flex-none"
export const RICH_BAR_END = "ml-auto flex flex-none items-center gap-0.5 w-narrow:contents"
export const RICH_BAR_STYLE = "flex min-w-0 items-center w-narrow:flex-none"
export const RICH_BAR_GROUP = "flex flex-none items-center gap-0.5 w-narrow:contents"
export const RICH_TOOL_PHONE = "h-11! w-11! min-w-9 flex-initial!"
export const RICH_FIND = "flex flex-none items-center gap-0.5 px-2 pb-1"
export const RICH_COUNT = "min-w-12 flex-none text-center font-sans text-meta text-subtle-foreground tabular-nums"

export const RICH_SLASH =
  "fixed top-0 left-0 z-30 flex max-h-[min(calc(var(--vvh,100dvh)*0.4),320px)] w-60 max-w-[calc(100vw-16px)] flex-col overflow-y-auto rounded-md border-hairline border-border-strong bg-popover p-1.5 font-sans text-meta shadow-popover motion-safe:animate-pop-in"
