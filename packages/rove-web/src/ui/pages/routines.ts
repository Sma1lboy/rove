export const RT_BODY =
  "grid min-h-0 flex-1 grid-cols-[minmax(260px,2fr)_minmax(0,3fr)] gap-4 rt-narrow:flex rt-narrow:flex-col rt-narrow:overflow-y-auto"
export const RT_LIST =
  "flex min-h-0 flex-col gap-3 overflow-y-auto scrollbar-none rt-narrow:shrink-0 rt-narrow:overflow-visible"
export const RT_GROUP_COUNT = "font-normal text-subtle-foreground"

export const RT_ROW_SUB = "truncate text-meta text-muted-foreground"
export const RT_ROW_FAIL = "flex min-w-0 gap-1 text-meta"
export const RT_FAILURE = "flex flex-wrap items-baseline gap-x-2 gap-y-1 text-meta"
export const RT_DETAIL =
  "flex min-h-0 flex-col gap-2 overflow-y-auto py-0 pr-0 pl-4 [border-left:var(--hairline)_solid_var(--line)] [&_h2]:m-0 [&_p]:m-0 [&>*]:shrink-0 [&>h2]:mt-2 rt-narrow:shrink-0 rt-narrow:overflow-visible rt-narrow:pt-3 rt-narrow:pl-0 rt-narrow:[border-left:none] rt-narrow:[border-top:var(--hairline)_solid_var(--line)]"
export const RT_HEAD = "flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5"
export const RT_NAME = "min-w-0 flex-[1_1_12rem] font-sans text-display font-semibold normal-nums wrap-anywhere"
export const RT_META =
  "mx-0 mt-1 mb-0 grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1 [&_dd]:m-0 [&_dd]:wrap-anywhere [&_dd_.mono]:whitespace-pre"
export const rtPromptClass = (open: boolean): string =>
  `rounded-item bg-secondary px-3 py-2 select-text whitespace-pre-wrap wrap-anywhere ${open ? "max-h-[24lh] overflow-y-auto" : ""}`
export const RT_PROMPT_CLAMP = "line-clamp-4"

export const RT_RUN = "min-w-0 text-meta leading-[inherit] text-foreground"
const RUN_LINE = "flex w-full min-w-0 items-center gap-2 py-0.5 text-inherit"
export const RT_RUN_COUNT = "ml-2 text-subtle-foreground"
const RUN_INDENT = "pl-[calc(11px+8px)]"
export const RT_RUN_UNDER = `${RUN_INDENT} text-muted-foreground wrap-anywhere`
export const RT_RUN_LINE = RUN_LINE
export const RT_RUN_OPEN = `${RUN_LINE} cursor-pointer border-none bg-transparent p-0 text-left font-[inherit] hover:underline transition-transform duration-120 active:scale-99 motion-reduce:active:scale-none motion-reduce:transition-none`
export const RT_GROW = "min-w-0 flex-1 truncate"
export const RT_RUN_ERROR = `${RUN_INDENT} text-subtle-foreground [&_summary]:cursor-pointer [&_summary]:list-none [&_summary]:truncate [&_summary::-webkit-details-marker]:hidden [&[open]_summary]:whitespace-normal [&_pre]:mx-0 [&_pre]:mt-1 [&_pre]:mb-2 [&_pre]:max-h-[16lh] [&_pre]:overflow-auto [&_pre]:rounded-sm [&_pre]:bg-secondary [&_pre]:px-2 [&_pre]:py-2 [&_pre]:whitespace-pre-wrap [&_pre]:wrap-anywhere [&_pre]:text-muted-foreground`
export const RT_RESPONSE = "[&+&]:mt-2"
export const rtResponseClass = (mono: boolean): string =>
  `select-text wrap-anywhere text-meta ${mono ? "whitespace-pre-wrap" : "leading-[inherit]"}`
export const RT_RUN_HEAD = "flex items-center gap-2 text-meta"
export const RT_RESPONSE_TEXT = RUN_INDENT
export const RT_RESPONSE_MD = "[&_p]:mb-2"

export const RT_WHEN = "flex flex-wrap items-center gap-2"
export const RT_TIME = "w-auto! min-w-28 touch:min-h-11"
export const RT_DAYS = "grid grid-cols-7 gap-2"
export const RT_DAY = "min-w-0 px-0! text-center"

export const RT_NEXT = "m-0 min-h-[2lh] text-meta text-muted-foreground"
