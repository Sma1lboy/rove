export const RT_PAGE = "flex flex-col overflow-hidden @container"
export const RT_BODY =
  "mt-2.5 grid min-h-0 flex-1 grid-cols-[minmax(260px,2fr)_minmax(0,3fr)] gap-4 rt-narrow:flex rt-narrow:flex-col rt-narrow:overflow-y-auto"
export const RT_LIST =
  "flex min-h-0 flex-col gap-3 overflow-y-auto scrollbar-none rt-narrow:shrink-0 rt-narrow:overflow-visible"
export const RT_GROUP = "m-0 flex items-center gap-2 px-2 pt-0 pb-1 font-sans text-meta font-semibold text-foreground"
export const RT_GROUP_COUNT = "font-normal text-subtle-foreground"
export const rtRowClass = (cursor: boolean): string =>
  `flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-sm px-2 py-1.5 select-none ${cursor ? "bg-selected" : "hover:bg-accent"}`
export const RT_ROW_LINE = "flex min-w-0 items-center gap-2.5"
export const rtNameClass = (off: boolean): string =>
  `min-w-0 flex-1 truncate font-medium ${off ? "text-muted-foreground" : "text-foreground"}`
export const RT_WHEN = "flex flex-none items-center gap-2 whitespace-nowrap text-meta text-muted-foreground"
export const RT_ROW_SUB = "truncate text-meta text-muted-foreground"
export const RT_ROW_FAIL = "flex min-w-0 gap-1.5 text-meta"
export const RT_DETAIL =
  "flex min-h-0 flex-col gap-1.5 overflow-y-auto py-0 pr-0 pl-4 [border-left:var(--hairline)_solid_var(--line)] [&_h2]:m-0 [&_p]:m-0 [&>*]:shrink-0 [&>h2]:mt-2.5 rt-narrow:shrink-0 rt-narrow:overflow-visible rt-narrow:pt-3 rt-narrow:pl-0 rt-narrow:[border-left:none] rt-narrow:[border-top:var(--hairline)_solid_var(--line)]"
export const RT_HEAD = "flex flex-wrap items-baseline justify-between gap-3"
export const RT_NAME = "font-sans text-display font-semibold normal-nums wrap-anywhere"
export const RT_META =
  "mx-0 mt-1 mb-0 grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-3.5 gap-y-1 [&_dd]:m-0 [&_dd]:wrap-anywhere [&_dd_.mono]:whitespace-pre"
export const rtPromptClass = (open: boolean): string =>
  `rounded-sm bg-secondary px-2.5 py-2 select-text whitespace-pre-wrap wrap-anywhere ${open ? "max-h-[24lh] overflow-y-auto" : ""}`
export const RT_PROMPT_CLAMP = "line-clamp-4"

export const RT_RUN = "min-w-0 text-meta leading-[inherit] text-foreground"
const RUN_LINE = "flex w-full min-w-0 items-center gap-2.5 py-0.5 text-inherit"
export const RT_RUN_COUNT = "ml-1.5 text-subtle-foreground"
export const RT_RUN_LINE = RUN_LINE
export const RT_RUN_OPEN = `${RUN_LINE} cursor-pointer border-none bg-transparent p-0 text-left font-[inherit] hover:underline transition-transform duration-120 active:scale-99 motion-reduce:active:scale-none motion-reduce:transition-none`
export const RT_GROW = "min-w-0 flex-1 truncate"
export const RT_RUN_ERROR =
  "pl-[calc(11px+10px)] text-subtle-foreground [&_summary]:cursor-pointer [&_summary]:list-none [&_summary]:truncate [&_summary::-webkit-details-marker]:hidden [&[open]_summary]:whitespace-normal [&_pre]:mx-0 [&_pre]:mt-1 [&_pre]:mb-1.5 [&_pre]:max-h-[16lh] [&_pre]:overflow-auto [&_pre]:rounded-sm [&_pre]:bg-secondary [&_pre]:px-2 [&_pre]:py-1.5 [&_pre]:whitespace-pre-wrap [&_pre]:wrap-anywhere [&_pre]:text-muted-foreground"
export const RT_RESPONSE = "[&+&]:mt-1.5"
export const rtResponseClass = (mono: boolean): string =>
  `select-text whitespace-pre-wrap wrap-anywhere text-meta ${mono ? "" : "leading-[inherit]"}`
export const RT_RUN_HEAD = "flex items-center gap-2.5 text-meta"
export const RT_RESPONSE_TEXT = "pl-[calc(11px+10px)]"

export const RT_CRON = "flex flex-wrap gap-x-4.5 gap-y-1 w-narrow:gap-x-2"
export const rtCronCellClass = (active: boolean): string =>
  `flex min-w-[5ch] flex-col gap-0.5 rounded-sm border-hairline px-1.5 py-1 text-left font-mono text-body normal-nums [&>span]:text-meta [&>span]:text-subtle-foreground ${active ? "border-primary font-semibold text-primary" : "border-transparent font-normal"}`
export const RT_CRON_STEP = "hidden gap-2 px-1 pt-0.5 pb-1.5 touch:flex"
export const RT_CRON_STEP_BUTTON =
  "grid h-8 w-11 place-items-center touch-manipulation rounded-sm border-hairline border-border bg-secondary text-display text-foreground"
