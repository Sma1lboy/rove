import { COMPOSER_FRAME } from "../controls/text.ts"
import { BLOCK_CARD, blockTabClass } from "../shell/blocks.ts"
import { CHAT_MAIN } from "../shell/shell.ts"

export const SHARED_PAGE =
  "flex h-full min-h-0 justify-center bg-sidebar px-4 pt-3.5 pb-4 font-sans w-narrow:bg-background w-narrow:p-0"
export const SHARED_COLUMN = "flex min-h-0 w-full max-w-[calc(var(--container-3xl)+--spacing(8))] flex-col"
export const SHARED_HEAD =
  "relative flex min-h-[34px] flex-none flex-wrap items-center gap-x-3 gap-y-1 pb-1 pl-1 pr-1 w-narrow:border-b w-narrow:border-border/60 w-narrow:px-2 w-narrow:py-1.5"
export const SHARED_TAB = `${blockTabClass({ active: true, focused: true, lifted: false })} m-0 w-auto! min-w-44 max-w-full cursor-default! text-meta font-normal w-narrow:max-w-[calc(100%-9rem)]`
export const SHARED_META =
  "ml-auto flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted-foreground w-narrow:ml-0 w-narrow:pl-1"
export const SHARED_CARD = `${BLOCK_CARD} flex min-h-0 flex-1 flex-col overflow-hidden w-narrow:rounded-none w-narrow:border-0`
export const SHARED_NOTICE =
  "m-auto flex max-w-[min(460px,100%)] flex-col items-center gap-3 p-6 text-center [&_p]:m-0"
export const GUEST_DOT = "size-1.5 flex-none rounded-full"
export const GUEST_THREAD = `${CHAT_MAIN} [--chat-top:--spacing(4)] [&>div>p]:px-[max(--spacing(3),calc((100%-var(--container-3xl))/2))] [&>div>pre]:mb-36 [&>div>pre]:px-[max(--spacing(3),calc((100%-var(--container-3xl))/2))] [&_[data-tp-part=transcript]>div:last-child]:px-1.5 [&_[data-tp-part=transcript]>div:last-child]:pb-1.5`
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
  "inline-flex items-center gap-1.5 rounded-control bg-secondary px-2 py-0.5 text-meta text-foreground w-narrow:absolute w-narrow:right-2 w-narrow:top-2.5"
export const GUEST_OWNER_WAIT =
  "mb-2 flex items-center gap-2 rounded-item border-hairline border-warning/40 bg-warning/10 px-3 py-1.5 text-meta text-foreground motion-safe:animate-fade-in"
export const GUEST_QUEUE_WRAP = "mb-2 overflow-hidden rounded-item border-hairline border-border bg-card"
