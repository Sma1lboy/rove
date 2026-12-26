import { COMPOSER_FRAME } from "../controls/text.ts"
import { CHAT_MAIN } from "../shell/shell.ts"

const GUTTER = "px-[max(--spacing(3),calc((100%-var(--container-3xl))/2))]"
export const GUEST_HEAD = `${GUTTER} flex-none border-b border-border/60 pt-8 pb-4 w-narrow:pt-5 w-narrow:pb-3`
export const GUEST_TITLE =
  "m-0 text-[28px] leading-tight font-semibold tracking-[-0.02em] text-balance w-narrow:text-[22px]"
export const GUEST_DOT = "absolute top-[0.6em] left-0 size-1.5 rounded-full"
export const GUEST_THREAD = `${CHAT_MAIN} [&>div>p]:px-[max(--spacing(3),calc((100%-var(--container-3xl))/2))] [&>div>pre]:mb-36 [&>div>pre]:px-[max(--spacing(3),calc((100%-var(--container-3xl))/2))]`
export const GUEST_ASK_CARD = `flex flex-col gap-1 ${COMPOSER_FRAME} px-4 pt-3 pb-2`
export const GUEST_ASK_FIELD =
  "w-full border-0 bg-transparent p-0 font-sans text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:placeholder:text-muted-foreground"
export const GUEST_ASK_SEND =
  "relative grid size-8 min-h-0! flex-none place-items-center rounded-full! border-0 p-0! touch:after:absolute touch:after:content-[''] touch:after:-inset-1.5"
export const GUEST_RISK_BOX =
  "flex items-start gap-2.5 rounded-item border-hairline border-warning/40 bg-warning/10 px-3 py-2 text-meta text-foreground"
export const GUEST_PARTICIPANT_LIST =
  "flex flex-col divide-y divide-border rounded-item border-hairline border-border bg-secondary/40"
export const GUEST_PARTICIPANT_ROW = "flex items-center justify-between gap-3 px-3 py-2"
export const GUEST_STATE_PILL =
  "inline-flex items-center gap-1.5 rounded-control bg-secondary px-2 py-0.5 text-meta text-foreground"
export const GUEST_OWNER_WAIT =
  "mt-2 flex items-center gap-2 rounded-item border-hairline border-warning/40 bg-warning/10 px-3 py-1.5 text-meta text-foreground motion-safe:animate-fade-in"
export const GUEST_QUEUE_WRAP = "mb-2 overflow-hidden rounded-item border-hairline border-border bg-card"
