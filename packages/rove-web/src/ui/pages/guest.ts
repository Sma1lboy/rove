import { COMPOSER_FRAME } from "../controls/text.ts"
import { CHAT_MAIN } from "../shell/shell.ts"

const GUTTER = "px-[max(--spacing(3),calc((100%-var(--container-3xl))/2))]"
export const GUEST_HEAD = `${GUTTER} flex-none pt-10 pb-5 w-narrow:pt-6 w-narrow:pb-3`
export const GUEST_TITLE =
  "m-0 text-[28px] leading-tight font-semibold tracking-[-0.02em] text-balance w-narrow:text-[22px]"
export const GUEST_DOT = "absolute top-[0.6em] left-0 size-1.5 rounded-full"
export const GUEST_THREAD = `${CHAT_MAIN} [&>div>p]:px-[max(--spacing(3),calc((100%-var(--container-3xl))/2))] [&>div>pre]:mb-36 [&>div>pre]:px-[max(--spacing(3),calc((100%-var(--container-3xl))/2))]`
export const GUEST_ASK_CARD = `flex flex-col gap-1 ${COMPOSER_FRAME} px-3.5 pt-3 pb-2.5`
export const GUEST_ASK_FIELD =
  "w-full border-0 bg-transparent p-0 font-sans text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:placeholder:text-muted-foreground"
