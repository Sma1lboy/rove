import { ROOMY_HIT } from "@sma1lboy/rove-ui/button.tsx"
import { GLASS_HOVER_IN, PRESS, glass } from "@sma1lboy/rove-ui/glass.ts"
import { AREA_ROUND, EASE_COLORS, FIELD_EDGE } from "@sma1lboy/rove-ui/recipes.ts"

export const BOT_AVATAR = "block flex-none object-contain"
export const BOT_AVATAR_ROW = `${BOT_AVATAR} size-8`
export const BOT_AVATAR_INLINE = "inline-block size-4 flex-none object-contain align-text-bottom"
export const BOT_AVATAR_HERO = `${BOT_AVATAR} size-16`
export const BOT_TOP = `group/glass pointer-events-none! flex max-w-full min-w-0 flex-col items-center rounded-full text-foreground focus-visible:outline-1 focus-visible:outline-ring ${PRESS}`
const BOT_TOP_SHAPE = `pointer-events-auto cursor-pointer rounded-full ${glass()} ${GLASS_HOVER_IN}`
export const BOT_TOP_DISC = `${BOT_TOP_SHAPE} relative z-1 grid aspect-square w-16 max-w-full flex-none place-items-center`
export const BOT_TOP_FACE = `${BOT_AVATAR} aspect-square h-auto w-7/8`
export const BOT_TOP_PHOTO = "rounded-full object-cover"
export const BOT_TOP_NAME = `${BOT_TOP_SHAPE} relative -mt-1 max-w-full truncate px-2 py-0.5 font-sans text-meta font-semibold text-foreground`
export const BOT_ROW = "min-h-[calc(var(--rail-row)+14px)] gap-2"
export const BOT_ROW_TEXT = "flex min-w-0 flex-auto flex-col leading-[1.3]"
const MEMBER_TONES = [
  "text-syntax-function",
  "text-syntax-type",
  "text-syntax-string",
  "text-syntax-number",
  "text-info",
  "text-syntax-operator",
]
export function memberTone(members: readonly { taskId: string }[] | undefined, taskId?: string): string {
  const at = members?.findIndex((m) => m.taskId === taskId) ?? -1
  return at < 0 ? "text-foreground" : (MEMBER_TONES[at % MEMBER_TONES.length] ?? "text-foreground")
}
export const BOT_ROW_SUB = "truncate text-meta text-subtle-foreground"
export const GROUP_FRAME =
  "relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background font-sans text-body wide:overflow-visible wide:bg-transparent"
export const GROUP_CARD =
  "flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background wide:rounded-overlay wide:border-hairline wide:border-border"
export const GROUP_HEAD =
  "flex h-8.5 flex-none items-center gap-0.5 pr-0.5 pl-1 [--rail-tools-width:100px] rail-folded:pl-[calc(var(--rail-tools-width)+var(--shell-inset-left,0px))]"
export const GROUP_TITLE =
  "flex h-7 min-w-0 flex-initial cursor-pointer items-center gap-2 rounded-control px-2 text-left focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring"
export const BOT_UNREAD = "size-2 flex-none rounded-full bg-error motion-safe:animate-bubble-in"
export const BOT_TROUBLE = "mr-1 inline-flex translate-y-px text-warning"
export const BOT_ASKS_LINK = `${ROOMY_HIT} cursor-pointer underline decoration-dotted underline-offset-2 ${EASE_COLORS} hover:text-foreground`

export const BOT_AVATAR_NEW = `${BOT_AVATAR} mx-auto my-1 size-28 short:my-0 short:size-18`
export const BOT_DIALOG_BODY = "flex min-h-0 flex-1 flex-col gap-3 [&_p]:m-0"
export const BOT_AVATAR_START = `${BOT_AVATAR} size-14 short:size-11 w-narrow:size-11`
export const BOT_START = `flex w-full min-w-0 items-center gap-2 rounded-item px-2 py-2 text-left ${EASE_COLORS} hover:bg-accent active:scale-97 active:bg-accent motion-reduce:active:scale-none touch:py-2`
export const BOT_STARTS = "-mx-2 flex flex-col"
export const BOT_START_SUB = "line-clamp-2 text-meta text-subtle-foreground"
export const BOT_START_SUB_ONE = "truncate text-meta text-subtle-foreground"
export const BOT_ROLE_ROW = "flex items-center gap-1 motion-safe:animate-fade-in"
export const BOT_DIALOG = "overflow-x-hidden"
export const BOT_STEP = "motion-safe:animate-fade-in w-narrow:gap-2"
export const BOT_LOOK_BOX = "flex h-52 flex-none flex-col motion-safe:animate-fade-in"
export const BOT_SETUP = "flex-none w-narrow:pb-2 [&>section>div>*]:py-2"

export const BOT_SHEET = "flex max-h-[80dvh] min-h-0 flex-col"
export const BOT_PANEL = "flex min-h-0 flex-1 flex-col overflow-y-auto pb-4 font-sans text-body"
export const BOT_HERO = "flex items-center gap-3 border-b-hairline border-border px-4 py-4"
export const BOT_NAME = "m-0 truncate text-display font-semibold text-foreground"
export const BOT_STATE = "flex items-center gap-1 text-meta text-muted-foreground"
export const BOT_STATE_LEAD = "inline-grid size-3.5 flex-none place-items-center"
export const BOT_RUNTIME = "mt-0.5 flex min-w-0 items-center gap-1 text-meta text-subtle-foreground"
export const BOT_COUNT = "text-warning tabular-nums"
export const BOT_ASK =
  "flex flex-col gap-2 rounded-panel border-hairline border-[color-mix(in_srgb,var(--warning)_40%,var(--line))] bg-panel px-4 py-4 [&+&]:mt-1"
export const BOT_ASKS = "flex flex-col gap-3 not-has-[[data-tp-part=gate-ask]]:hidden"
export const BOT_ASK_CONTEXT = "m-0 text-meta text-muted-foreground wrap-anywhere"
export const BOT_ASK_HEAD = "flex min-w-0 items-start gap-1"
export const BOT_ASK_SKIP = "ml-auto -my-1 flex-none pr-3 touch:-my-2 [&_svg]:[justify-self:end]"
export const BOT_ASK_TABS = "flex-nowrap! overflow-x-auto touch:[scrollbar-width:none] touch:[&_[role=tab]]:px-1"
export const BOT_ASK_TITLE = "flex min-w-0 flex-1 flex-col gap-2"
export const BOT_ASK_FACE = "flex items-center gap-3"
export const BOT_ASK_LOOK = BOT_LOOK_BOX
export const BOT_ASK_ANSWERED = "m-0 flex items-baseline gap-1 pt-0.5 text-body text-foreground wrap-anywhere"
export const BOT_ASK_CHOICES = "flex flex-wrap items-center gap-1 pt-0.5"
export const ASK_OPTIONS = "flex flex-col gap-1 pt-0.5 touch:gap-2"
export const ASK_OPTIONS_CAP =
  "narrow:[&_[data-ask-options]]:max-h-[min(calc(var(--vvh,100dvh)*0.4),17.5rem)] narrow:[&_[data-ask-options]]:overflow-y-auto narrow:[&_[data-ask-options]]:overscroll-contain narrow:[&_[data-ask-options]]:scrollbar-none narrow:[&_[data-ask-options]]:[mask-image:linear-gradient(transparent,#000_min(var(--above,0px),1.5rem),#000_calc(100%-min(var(--below,0px),1.5rem)),transparent)]"
export const askOptionClass = (picked: boolean): string =>
  `relative flex min-h-9 w-full flex-none items-start gap-2 rounded-item px-3 py-2.5 text-left text-body ${EASE_COLORS} focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring narrow:focus-visible:-outline-offset-2 disabled:cursor-default touch:min-h-11 touch:py-3 narrow:min-h-11 ${picked ? "bg-primary-soft" : "bg-secondary hover:bg-accent active:bg-selected disabled:opacity-70"}`
export const ASK_OPTION_LEAD = "grid h-[1lh] w-3.5 flex-none place-items-center"
export const ASK_OPTION_DOT = "size-1 rounded-full bg-border-strong"
export const ASK_OPTION_TEXT = "min-w-0 flex-1 wrap-anywhere"
export const ASK_OPTION_DETAIL = "mt-0.5 block text-meta text-muted-foreground"
export const ASK_OPTION_PICKED =
  "absolute top-2 right-1.5 rounded-full bg-card px-2 py-0.5 text-meta text-success narrow:sr-only motion-safe:animate-fade-in"
export const ASK_OPTION_END = "flex flex-none items-center self-center text-subtle-foreground"
export const BOT_PENDING_ROW = "h-6 touch:h-7"
export const BOT_LINE = "flex min-h-6 touch:min-h-7 min-w-0 items-center justify-start gap-2 text-left leading-body"
export const BOT_LINE_ROW = `${BOT_LINE} ${EASE_COLORS} hover:text-foreground`
export const BOT_LINE_MUTED = `${BOT_LINE} text-muted-foreground ${EASE_COLORS} hover:text-foreground`
export const BOT_LINE_LEAD = "inline-grid size-[11px] flex-none place-items-center narrow:size-4 text-subtle-foreground"
export const BOT_LINE_TEXT = "min-w-0 flex-auto truncate"
export const BOT_LINE_STACK = "flex min-w-0 flex-auto flex-col py-0.5"
export const BOT_REPORT = "truncate text-meta text-muted-foreground"
export const BOT_LINE_META = "ml-auto flex flex-none items-center gap-2 text-meta text-subtle-foreground"
export const BOT_FOLD_TOGGLE = `${BOT_LINE} text-meta text-subtle-foreground ${EASE_COLORS} hover:text-foreground`
export const BOT_FOLD_LIST = "flex flex-col gap-1 pt-1"
const OPENS = `w-fit rounded-control py-2 pr-4 font-sans text-body text-foreground ${EASE_COLORS} animate-rise-in hover:bg-accent active:scale-97 motion-reduce:animate-none motion-reduce:active:scale-none`
export const BOT_MADE = `ml-6 bg-card pl-2 max-w-[calc(100%-1.5rem)] ${OPENS}`
export const PAGE_OPENS = `${OPENS} max-w-full bg-secondary pl-3 touch:min-h-11`
export const BOT_AVATAR_LAND = "motion-safe:animate-bot-land"
const WHEN = "flex-none whitespace-nowrap text-meta text-muted-foreground tabular-nums"
export const BOT_WHEN = `min-w-16 ${WHEN}`
export const BOT_WHEN_WIDE = `min-w-30 ${WHEN}`
export const BOT_EMPTY = "m-0 flex min-h-6 touch:min-h-7 items-center text-meta text-subtle-foreground"
export const BOT_CONNS = "grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2"
export const botConn = (on: boolean): string =>
  `flex min-h-12 min-w-0 items-center gap-2 rounded-item border-hairline px-2 py-2 ${on ? "border-border bg-card" : "border-dashed border-border text-muted-foreground"}`
export const BOT_CONN_TEXT = "flex min-w-0 flex-auto flex-col leading-[1.25]"
export const BOT_CONN_SUB = "truncate text-meta text-subtle-foreground"
export const BOT_FILE = "flex flex-col gap-1 rounded-panel outline-hairline outline-border bg-panel px-4 py-2"
export const BOT_FILE_TOP = "flex min-h-7 items-center justify-between gap-2"
export const BOT_FILE_EDIT = `min-h-48 w-full resize-y ${AREA_ROUND} ${FIELD_EDGE} bg-background px-3 py-2 font-mono text-meta leading-[1.5] text-foreground outline-none`
export const BOT_PAT = `relative flex-none cursor-pointer rounded-full ${EASE_COLORS} hover:scale-104 motion-reduce:hover:scale-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring`
export const BOT_PAT_BODY = "block origin-bottom"
export const BOT_PAT_HEART =
  "pointer-events-none absolute -top-1 left-[calc(50%-0.5rem)] text-destructive motion-safe:animate-bot-pat-heart motion-reduce:animate-fade-out"
export const BOT_FILE_ACTIONS = "flex justify-end gap-1"
export const BOT_FILE_ASK = `min-h-16 w-full resize-y ${AREA_ROUND} ${FIELD_EDGE} bg-background px-3 py-2 font-sans text-body leading-[1.4] text-foreground outline-none`
export const BOT_FILE_NAME = "font-mono text-meta text-foreground"
export const BOT_FILE_BODY = "m-0 wrap-anywhere whitespace-pre-wrap text-meta text-muted-foreground"

export const GROUP_REACTED = "[anchor-scope:--msg-reacts]"
export const GROUP_REACTIONS =
  "msg-reacted pointer-events-none flex items-center gap-2 transition-opacity duration-120 motion-reduce:transition-none"
export const GROUP_REACTION = "flex h-5 items-center gap-1 motion-safe:animate-bubble-in"
export const GROUP_REACTION_EMOJI = "grid size-4 place-items-center font-emoji text-display leading-none select-none"
export const botFace = (animated: boolean): string =>
  animated
    ? "relative inline-block motion-safe:animate-fade-in"
    : "relative inline-block [&_*]:animate-none [&_*]:transition-none"
export const BOT_FACE_BODY =
  "absolute inset-0 origin-[50%_85%] transition-transform duration-180 ease-out motion-reduce:transition-none"
export const BOT_PLUSH =
  "pointer-events-none absolute -inset-[18%] block size-[136%] max-w-none transition-[scale,translate] duration-450 ease-out motion-reduce:transition-none [&_path[stroke-linejoin]]:stroke-muted-foreground [&_path[stroke-linejoin]]:[stroke-width:7px]"
export const BOT_PLUSH_BALL =
  "[&_g+image:last-child]:origin-center [&_g+image:last-child]:scale-170 [&_g+image:last-child]:[transform-box:fill-box] [&_g+image:last-child]:[filter:drop-shadow(0_0_3px_var(--background))_drop-shadow(0_0_2px_var(--background))]"
export const BOT_FACE_LAYER = "absolute inset-0 size-full object-contain"
export const BOT_FACE_BADGE =
  "absolute -right-[4%] -top-[4%] grid size-[36%] place-items-center rounded-full ring-[1.5px] ring-background motion-safe:animate-bubble-in [&>svg]:size-[76%]!"
const FACE_MOTION = {
  idle: "",
  working: "motion-safe:translate-y-[2%] motion-safe:rotate-[-2deg]",
  waiting: "motion-safe:rotate-[5deg]",
  done: "motion-safe:animate-bot-done",
} as const
const FACE_BADGE = {
  idle: "",
  working: "bg-[#c9ccd3] text-[#111]",
  waiting: "bg-[#f5c400] text-[#111]",
  done: "bg-[#19b24b] text-[white]",
  failed: "bg-[#e5484d] text-[white]",
  asleep: "bg-[#c9ccd3] text-[#111]",
} as const
export const botFaceMotion = (action: keyof typeof FACE_MOTION): string => FACE_MOTION[action]
export const botFaceBadge = (action: keyof typeof FACE_BADGE): string => FACE_BADGE[action]

export const BOT_LOOK = "flex flex-col gap-2"
export const botLookWrap = (moreBelow: boolean): string =>
  `relative flex min-h-0 flex-1 flex-col border-b-hairline transition-colors duration-120 ease-out motion-reduce:transition-none ${
    moreBelow ? "border-border" : "border-transparent"
  }`
export const BOT_LOOK_SCROLL = "-mx-2 min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-2"
export const botLookFade = (edge: "top" | "bottom", on: boolean): string =>
  `pointer-events-none absolute -inset-x-2.5 ${
    edge === "top" ? "top-0 h-5 bg-gradient-to-b" : "bottom-0 h-8 bg-gradient-to-t"
  } from-popover to-transparent transition-opacity duration-120 ease-out motion-reduce:transition-none ${
    on ? "opacity-100" : "opacity-0"
  }`
export const BOT_LOOK_ON = "border-border-strong bg-selected"
export const BOT_LOOK_GRID = "grid grid-cols-[repeat(auto-fill,minmax(2.625rem,1fr))] gap-2"
export const BOT_LOOK_SWATCHES = "flex flex-wrap items-center gap-1 py-0.5 touch:gap-2"
export const botLookPart = (on: boolean): string =>
  `block aspect-square w-full rounded-item bg-card p-0.5 ${EASE_COLORS} hover:bg-accent active:scale-95 motion-reduce:active:scale-none ${
    on ? "outline-2 outline-border-strong" : "outline-1 outline-border"
  }`
export const botLookSwatch = (on: boolean): string =>
  `size-6 flex-none rounded-full touch:size-9 ${EASE_COLORS} active:scale-92 motion-reduce:active:scale-none ${
    on ? "outline-2 outline-offset-2 outline-border-strong" : "outline-1 outline-border"
  }`

export const botLookColor = (custom: boolean): string =>
  `${botLookSwatch(custom)} overflow-hidden focus-within:ring-2 focus-within:ring-border-strong ${
    custom ? "" : "bg-[conic-gradient(#f46,#fc5,#6c8,#5cf,#96f,#f46)]"
  }`
export const BOT_FAILED = "items-start py-2 font-sans [&>[data-row-lead]]:mt-2"
export const BOT_FAILED_UNDER = "flex pb-2 pl-6 font-sans text-meta text-subtle-foreground"
export const BOT_FAILED_BODY = "flex min-w-0 flex-1 flex-col gap-1"
export const BOT_FAILED_HEAD = "m-0 text-foreground"
export const BOT_FAILED_LINE = "m-0 wrap-anywhere"
export const BOT_FAILED_ACTS = "mt-1 flex flex-wrap items-center gap-2"
export const BOT_CONN_NOTE = "m-0 mt-2 text-meta text-subtle-foreground"
export const BOT_AVATAR_CHILD = `${BOT_AVATAR} size-4 narrow:size-7`
export const CONVERSATION_HEAD =
  "absolute top-1.75 left-2 rail-folded:left-[calc(100px+--spacing(3))] z-20 flex min-h-7 max-w-[min(36rem,calc(100%-16rem))] rail-folded:max-w-[min(36rem,calc(100%-22rem))] items-center gap-1 rounded-item bg-background pr-2 font-sans text-body"
export const CONVERSATION_BOT = `flex h-7 flex-none items-center gap-2 rounded-control px-1.5 text-muted-foreground ${EASE_COLORS} hover:bg-accent hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring`
export const CONVERSATION_TITLE = "m-0 min-w-0 truncate px-1 text-body font-semibold text-foreground"
export const CONVERSATION_HERO =
  "flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 pb-40 text-center narrow:pt-[var(--chat-top,0px)]"
export const CONVERSATION_BRING =
  "flex min-h-9 w-fit cursor-pointer items-center gap-2 px-3 text-meta text-muted-foreground animate-fade-in motion-reduce:animate-none touch:min-h-11"

export const FILE_NEWS_ROW = "mt-2 font-sans"
export const FILE_NEWS_LIST = "flex flex-col gap-3 py-1 text-meta"
export const FILE_NEWS_FILE = "m-0 mb-1 text-subtle-foreground"
export const FILE_NEWS_LINE = "group/news m-0 flex gap-2 leading-normal text-muted-foreground wrap-anywhere"
export const FILE_NEWS_SIGN = "w-2 flex-none text-diff-added group-data-gone/news:text-diff-removed"
