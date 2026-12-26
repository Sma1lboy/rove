import { OVERLAY_BASE } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { GROW } from "@sma1lboy/rove-ui/grow.ts"
import { PHONE_TOP_COVER } from "../pages/settings.ts"

export const nbOverlay = (covered: boolean): string =>
  `${OVERLAY_BASE} top-(--vvt,0px) bottom-auto h-(--vvh,100dvh) pt-0! ${PHONE_TOP_COVER} ${covered ? "bg-background" : "bg-transparent"}`
export const NB_SCREEN =
  "dialog m-0 flex h-full max-h-none w-screen translate-x-[var(--back-x,0px)] max-w-none flex-col overflow-x-hidden border-0 bg-background p-0 text-inherit focus:outline-none motion-safe:animate-sheet-in [.is-leaving_&]:animate-sheet-out"
export const NB_TOP = "flex-none px-3 pt-[calc(env(safe-area-inset-top)+--spacing(1))]"
export const NB_TITLE = "m-0 truncate leading-14 font-sans text-title font-semibold text-foreground"
export const nbBody = (forward: boolean): string =>
  `flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain scrollbar-none px-3 pt-2 pb-6 ${forward ? "motion-safe:animate-push-in" : "motion-safe:animate-fade-in"}`
export const NB_FOOT =
  "flex flex-none flex-col gap-2 px-3 pt-2 pb-[max(--spacing(3),env(safe-area-inset-bottom))] keyboard:pb-2"
export const NB_PROMPT = "m-0 px-4 font-sans text-body text-muted-foreground"

export const NB_HERO = "flex flex-col items-center gap-3 pt-3"
export const NB_FACE = "relative rounded-full active:scale-96 motion-reduce:active:scale-none"
export const NB_FACE_BADGE =
  "absolute right-1 bottom-1 grid size-8 place-items-center short:-right-1.5 short:-bottom-0.5 short:size-6 short:border-1 rounded-full border-2 border-background bg-secondary text-foreground"
export const NB_NAME =
  "w-full max-w-80 border-0 border-b-hairline border-border bg-transparent px-2 pb-2 text-center font-sans text-[22px] leading-[1.3] font-semibold text-foreground outline-none placeholder:font-normal placeholder:text-subtle-foreground focus:border-primary"
export const NB_ROVE_NOTE = "m-0 max-w-80 text-center font-sans text-body text-muted-foreground"
export const NB_PURPOSE = `${GROW} block min-h-28 w-full resize-none border-0 bg-transparent px-4 py-3 font-sans text-body leading-[1.45] text-foreground outline-none placeholder:text-subtle-foreground focus:bg-control`
export const NB_NOTE = "m-0 px-4 font-sans text-meta text-muted-foreground [&_button]:inline"

export const NB_RUNS =
  "flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left font-sans hover:bg-accent active:bg-accent focus-visible:bg-accent focus-visible:outline-none"
export const NB_RUNS_TEXT = "flex min-w-0 flex-1 flex-col gap-0.5 text-body text-foreground"
export const NB_RUNS_SUB = "text-meta leading-[1.3] text-muted-foreground"
export const NB_RUNS_SHEET = "flex min-h-0 flex-col gap-2 overflow-y-auto px-3 pb-1"

export const NB_ROLE = "flex items-center pr-2"
export const NB_LOOK_BODY = "flex min-h-0 flex-1 flex-col px-5 pt-1"
