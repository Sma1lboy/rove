export const FIRST_RUN = "flex min-h-0 w-full flex-1 flex-col overflow-y-auto"
export const FIRST_RUN_COLUMN =
  "mx-auto mt-[clamp(0rem,calc(50dvh-21rem),12rem)] flex w-full max-w-130 flex-col items-center gap-4 px-5 py-7 text-center narrow:mt-0 narrow:pb-20"

export const STARLING_FRAME =
  "relative mb-3 aspect-[760/335] min-h-0 w-full max-w-[830px] shrink narrow:aspect-[760/465]"

export const FR_SCREEN = "transition-opacity duration-200 ease-in motion-reduce:transition-none"
export const FR_PLATE = "-my-3 w-[min(100%,26rem)]"
export const FR_STEPS = "flex justify-center gap-4 font-sans text-meta"
const STEP = { done: "text-muted-foreground", now: "text-ink", later: "text-subtle" } as const
export type StepState = keyof typeof STEP
export const frStepClass = (state: StepState): string =>
  `inline-flex items-center gap-1.5 whitespace-nowrap ${STEP[state]}`
export const frStepBoxClass = (state: Exclude<StepState, "done">): string =>
  `size-2 flex-none border ${state === "now" ? "animate-pulse border-foreground bg-foreground motion-reduce:animate-none" : "border-current"}`
export const FR_BLOCK = "flex w-full flex-col items-center gap-3"
export const FR_TITLE = "m-0 flex items-center justify-center gap-2 font-sans text-title font-semibold text-ink"
export const FR_SAY = "m-0 font-sans text-body text-muted-foreground"
export const FR_TIME = "m-0 font-sans text-body text-ink tabular-nums"
export const FR_TIME_FROM = "ml-2.5 text-subtle narrow:mt-1 narrow:ml-0 narrow:block"
export const FR_LOG = "mono m-0 flex min-h-[3.2em] w-full flex-col justify-end overflow-hidden text-meta text-subtle"
export const FR_LOG_LINE = "block truncate opacity-50 last:text-muted-foreground last:opacity-100"
export const FR_SLOT = "flex min-h-10 items-center"
export const FR_FOOT =
  "flex min-h-6 flex-wrap items-center justify-center gap-x-2 gap-y-1 font-sans text-meta text-subtle"
export const FR_RAW = "mono max-w-full basis-full select-text overflow-x-auto whitespace-nowrap"
export const frLackClass = (pictured: boolean): string =>
  `flex max-w-full items-center gap-3 font-sans text-meta text-muted-foreground ${pictured ? "text-left" : "text-center"}`
export const FR_LACK_TEXT = "m-0 min-w-0"
export const FR_LACK_COMMAND = "mono mt-0.5 block select-text overflow-x-auto whitespace-nowrap text-primary"
export const FR_WINDOW = "relative h-13.5 w-24 flex-none rounded-item border border-border bg-card"
export const FR_WINDOW_BAR = "absolute left-2 h-0.75 bg-border"
export const FR_WINDOW_PRESS =
  "absolute right-1.5 bottom-1.5 animate-pulse rounded-sm bg-info px-2 text-[10.5px] leading-normal font-semibold text-white motion-reduce:animate-none"
export const FR_ROW = "flex w-full max-w-[26rem] items-start justify-center gap-0.5"
export const FR_AGENT =
  "group flex min-w-0 max-w-20 flex-1 cursor-pointer flex-col items-center gap-1.5 rounded-item border-0 bg-transparent px-0 pt-2.5 pb-1.5 font-sans text-meta leading-[1.2] text-subtle outline-none transition-colors duration-150 aria-checked:text-ink motion-reduce:transition-none w-narrow:min-h-11"
export const FR_AGENT_ICON =
  "grid size-8 origin-bottom place-items-center opacity-50 grayscale transition-[opacity,filter,transform] duration-200 ease-out group-hover:opacity-85 group-aria-checked:scale-[1.22] group-aria-checked:opacity-100 group-aria-checked:grayscale-0 motion-reduce:transition-none"
export const FR_AGENT_NAME =
  "relative pb-1.5 text-center text-balance after:absolute after:bottom-0 after:left-1/2 after:h-0.5 after:w-3.5 after:-translate-x-1/2 after:scale-x-[.2] after:bg-primary after:opacity-0 after:transition after:duration-200 after:content-[''] group-aria-checked:after:scale-x-100 group-aria-checked:after:opacity-100 group-focus-visible:after:w-8 motion-reduce:after:transition-none"
const HAVE_DOT = "absolute -top-0.5 -right-1 size-1.5 rounded-full"
export const FR_AGENT_HAVE = { ready: `${HAVE_DOT} bg-success`, out: `${HAVE_DOT} bg-warning` } as const
export const FR_MORE_DOTS = "flex size-8 items-center justify-center gap-0.75 opacity-50 group-hover:opacity-85"
export const FR_MORE_DOT = "size-0.75 bg-current"
export const FR_CUSTOM_ICON = "flex items-center gap-3"
export const FR_DRAFT = "flex w-full max-w-[26rem] flex-col gap-1.5 text-left"
export const FR_DRAFT_NOTE = "m-0 font-sans text-meta text-subtle"
export const FR_SOLO = "mt-0! pt-0!"
