import { ROOMY_HIT } from "@sma1lboy/rove-ui/button.tsx"
import { GLASS_HOVER_IN, PRESS, glass } from "@sma1lboy/rove-ui/glass.ts"
import { EASE_COLORS, FIELD_EDGE } from "@sma1lboy/rove-ui/recipes.ts"

export const BOT_AVATAR = "block flex-none object-contain"
export const BOT_AVATAR_ROW = `${BOT_AVATAR} size-8`
export const BOT_AVATAR_INLINE = "inline-block size-4 flex-none object-contain align-text-bottom"
export const BOT_AVATAR_HERO = `${BOT_AVATAR} size-16`
export const BOT_TOP = `group/glass pointer-events-none! flex max-w-full min-w-0 flex-col items-center rounded-full text-foreground focus-visible:outline-1 focus-visible:outline-ring ${PRESS}`
const BOT_TOP_SHAPE = `pointer-events-auto cursor-pointer rounded-full ${glass()} ${GLASS_HOVER_IN}`
export const BOT_TOP_DISC = `${BOT_TOP_SHAPE} relative z-1 grid aspect-square w-16 max-w-full flex-none place-items-center`
export const BOT_TOP_FACE = `${BOT_AVATAR} aspect-square h-auto w-7/8`
export const BOT_TOP_PHOTO = "rounded-full object-cover"
export const BOT_TOP_NAME = `${BOT_TOP_SHAPE} relative -mt-1 max-w-full truncate px-2.5 py-0.5 font-sans text-meta font-semibold text-foreground`
export const BOT_ROW = "min-h-[calc(var(--rail-row)+14px)] gap-2.5"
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
export const BOT_UNREAD = "size-2 flex-none rounded-full bg-error motion-safe:animate-bubble-in"
export const BOT_TROUBLE = "mr-1 inline-flex translate-y-px text-warning"
export const BOT_ASKS_LINK = `${ROOMY_HIT} cursor-pointer underline decoration-dotted underline-offset-2 ${EASE_COLORS} hover:text-foreground`

export const BOT_AVATAR_NEW = `${BOT_AVATAR} mx-auto my-1 size-28 short:my-0 short:size-18`
export const BOT_DIALOG_BODY = "flex min-h-0 flex-1 flex-col gap-3 [&_p]:m-0"
export const BOT_AVATAR_START = `${BOT_AVATAR} size-14 short:size-11 w-narrow:size-11`
export const BOT_START = `flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left ${EASE_COLORS} hover:bg-accent active:scale-97 active:bg-accent motion-reduce:active:scale-none touch:py-2`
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
export const BOT_HERO = "flex items-center gap-3 border-b-hairline border-border px-3.5 py-3.5"
export const BOT_NAME = "m-0 truncate text-display font-semibold text-foreground"
export const BOT_STATE = "flex items-center gap-1.5 text-meta text-muted-foreground"
export const BOT_STATE_LEAD = "inline-grid size-3.5 flex-none place-items-center"
export const BOT_RUNTIME = "mt-0.5 flex min-w-0 items-center gap-1.5 text-meta text-subtle-foreground"
export const BOT_COUNT = "text-warning tabular-nums"
export const BOT_ASK =
  "flex flex-col gap-1.5 rounded-md border-hairline border-[color-mix(in_srgb,var(--warning)_40%,var(--line))] bg-card px-3 py-2.5"
export const BOT_ASK_CONTEXT = "m-0 text-meta text-muted-foreground wrap-anywhere"
export const BOT_ASK_FACE = "flex items-center gap-3"
export const BOT_ASK_LOOK = `${BOT_LOOK_BOX} [--sidebar:var(--card)]`
export const BOT_ASK_ANSWERED = "m-0 flex items-baseline gap-1.5 pt-0.5 text-body text-foreground wrap-anywhere"
export const BOT_ASK_CHOICES = "flex flex-wrap items-center gap-1.5 pt-0.5"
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
export const BOT_MADE = `ml-5.5 w-fit max-w-[calc(100%-1.375rem)] rounded-md bg-card py-1.5 pr-3 pl-1.5 font-sans text-body text-foreground ${EASE_COLORS} animate-rise-in hover:bg-accent active:scale-97 motion-reduce:animate-none motion-reduce:active:scale-none`
export const BOT_AVATAR_LAND = "motion-safe:animate-bot-land"
const WHEN = "flex-none whitespace-nowrap text-meta text-muted-foreground tabular-nums"
export const BOT_WHEN = `min-w-16 ${WHEN}`
export const BOT_WHEN_WIDE = `min-w-30 ${WHEN}`
export const BOT_EMPTY = "m-0 flex min-h-6 touch:min-h-7 items-center text-meta text-subtle-foreground"
export const BOT_CONNS = "grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2"
export const botConn = (on: boolean): string =>
  `flex min-h-12 min-w-0 items-center gap-2 rounded-md px-2.5 py-2 ${on ? "bg-card" : "border-hairline border-dashed border-border text-muted-foreground"}`
export const BOT_CONN_TEXT = "flex min-w-0 flex-auto flex-col leading-[1.25]"
export const BOT_CONN_SUB = "truncate text-meta text-subtle-foreground"
export const BOT_FILE = "flex flex-col gap-1 rounded-md bg-card px-3 py-2.5"
export const BOT_FILE_TOP = "flex min-h-7 items-center justify-between gap-2"
export const BOT_FILE_EDIT = `min-h-48 w-full resize-y rounded-sm ${FIELD_EDGE} bg-background px-2 py-1.5 font-mono text-meta leading-[1.5] text-foreground outline-none`
export const BOT_PAT = `relative flex-none cursor-pointer rounded-full ${EASE_COLORS} hover:scale-104 motion-reduce:hover:scale-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring`
export const BOT_PAT_BODY = "block origin-bottom"
export const BOT_PAT_HEART =
  "pointer-events-none absolute -top-1 left-[calc(50%-0.5rem)] text-destructive motion-safe:animate-bot-pat-heart motion-reduce:animate-fade-out"
export const BOT_FILE_ACTIONS = "flex justify-end gap-1.5"
export const BOT_FILE_ASK = `min-h-16 w-full resize-y rounded-sm ${FIELD_EDGE} bg-background px-2 py-1.5 font-sans text-body leading-[1.4] text-foreground outline-none`
export const BOT_FILE_NAME = "font-mono text-meta text-foreground"
export const BOT_FILE_BODY = "m-0 wrap-anywhere whitespace-pre-wrap text-meta text-muted-foreground"

export const botFace = (animated: boolean): string =>
  animated
    ? "relative inline-block motion-safe:animate-fade-in"
    : "relative inline-block [&_*]:animate-none [&_*]:transition-none"
export const BOT_FACE_BODY =
  "absolute inset-0 origin-[50%_85%] transition-transform duration-180 ease-out motion-reduce:transition-none"
export const BOT_FACE_LAYER = "absolute inset-0 size-full object-contain"
export const BOT_FACE_HAIR = "absolute inset-0 isolate"
export const BOT_FACE_SHADE = `${BOT_FACE_LAYER} mix-blend-multiply brightness-[1.75]`
export const BOT_FACE_BADGE =
  "absolute right-0 top-0 grid size-[38%] place-items-center rounded-full border-[1.5px] border-white shadow-[0_0_0_1px_#111]"
export const BOT_FACE_ICON = "size-[72%]"
export const BOT_FACE_HANDS = "pointer-events-none absolute inset-0 size-full overflow-visible"
export const BOT_FACE_EYE_TRACK = "transition-transform duration-120 ease-out motion-reduce:transition-none"
export const BOT_FACE_BLINK = "origin-center [transform-box:fill-box] motion-safe:animate-bot-blink"
export const BOT_FACE_FOCUS = "origin-center [transform-box:fill-box] scale-y-80"
export const BOT_FACE_WAIT_OPEN = "motion-safe:animate-bot-wait-open"
export const BOT_FACE_WAIT_SQUINT = "opacity-0 motion-safe:animate-bot-wait-squint motion-reduce:hidden"
export const BOT_FACE_MARK = "origin-[162px_30px] motion-safe:animate-bot-mark"
export const BOT_FACE_THUMB = "origin-[44px_170px] motion-safe:animate-bot-thumb"
export const BOT_FACE_SPARK = "origin-[28px_32px] opacity-0 motion-safe:animate-bot-spark motion-reduce:hidden"
export const botFaceTick = (second: boolean): string =>
  `opacity-0 motion-safe:animate-bot-tick motion-reduce:hidden ${second ? "[animation-delay:-300ms]" : ""}`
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
  done: "bg-[#19b24b] text-white",
} as const
export const botFaceMotion = (action: keyof typeof FACE_MOTION): string => FACE_MOTION[action]
export const botFaceBadge = (action: keyof typeof FACE_BADGE): string => FACE_BADGE[action]

export const BOT_LOOK = "flex flex-col gap-2"
export const botLookWrap = (moreBelow: boolean): string =>
  `relative flex min-h-0 flex-1 flex-col border-b-hairline transition-colors duration-120 ease-out motion-reduce:transition-none ${
    moreBelow ? "border-border" : "border-transparent"
  }`
export const BOT_LOOK_SCROLL = "-mx-2.5 min-h-0 flex-1 overflow-y-auto px-2.5 pt-1 pb-2.5"
export const botLookFade = (edge: "top" | "bottom", on: boolean): string =>
  `pointer-events-none absolute -inset-x-2.5 ${
    edge === "top" ? "top-0 h-5 bg-gradient-to-b" : "bottom-0 h-8 bg-gradient-to-t"
  } from-popover to-transparent transition-opacity duration-120 ease-out motion-reduce:transition-none ${
    on ? "opacity-100" : "opacity-0"
  }`
export const BOT_LOOK_ON = "border-border-strong bg-selected"
export const BOT_LOOK_GRID = "grid grid-cols-[repeat(auto-fill,minmax(2.625rem,1fr))] gap-1.5"
export const BOT_LOOK_SWATCHES = "flex flex-wrap items-center gap-1.5 py-0.5"
export const botLookPart = (on: boolean): string =>
  `block aspect-square w-full rounded-md bg-card p-0.5 ${EASE_COLORS} hover:bg-accent active:scale-95 motion-reduce:active:scale-none ${
    on ? "outline-2 outline-border-strong" : "outline-1 outline-border"
  }`
export const botLookSwatch = (on: boolean): string =>
  `size-6 flex-none rounded-full ${EASE_COLORS} active:scale-92 motion-reduce:active:scale-none ${
    on ? "outline-2 outline-offset-2 outline-border-strong" : "outline-1 outline-border"
  }`

export function botMitten(action: keyof typeof FACE_MOTION, right: boolean): string {
  const base =
    "origin-center [transform-box:fill-box] transition-transform duration-180 ease-out motion-reduce:transition-none"
  if (action === "working") return `${base} motion-safe:animate-bot-type ${right ? "[animation-delay:-230ms]" : ""}`
  if (right) return base
  if (action === "waiting") return `${base} translate-x-[24px] -translate-y-[18px] -rotate-45`
  if (action === "done")
    return `${base} -translate-x-[26px] -translate-y-[45px] -rotate-45 motion-safe:animate-bot-wave`
  return base
}

export const BOT_MESSENGER_PIN = "origin-[134px_55px] motion-safe:animate-messenger-flight"
const MESSENGER_POSE = {
  idle: "rotate-[13deg]",
  working: "translate-y-[4px]",
  waiting: "rotate-[17deg]",
  done: "-rotate-[8deg]",
} as const
export const botMessengerHead = (action: keyof typeof MESSENGER_POSE): string =>
  `origin-[91px_115px] transition-transform duration-180 ease-out motion-reduce:transition-none ${MESSENGER_POSE[action]}`
export const BOT_MESSENGER_WAVE = "origin-[122px_170px] motion-safe:animate-messenger-wave"

export const botLookColor = (custom: boolean): string =>
  `${botLookSwatch(custom)} overflow-hidden focus-within:ring-2 focus-within:ring-border-strong ${
    custom ? "" : "bg-[conic-gradient(#f46,#fc5,#6c8,#5cf,#96f,#f46)]"
  }`
export const BOT_FAILED = "items-start py-2 font-sans [&>[data-row-lead]]:mt-1.5"
export const BOT_FAILED_UNDER = "flex pb-2 pl-5.5 font-sans text-meta text-subtle-foreground"
export const BOT_FAILED_BODY = "flex min-w-0 flex-1 flex-col gap-1"
export const BOT_FAILED_HEAD = "m-0 text-foreground"
export const BOT_FAILED_LINE = "m-0 wrap-anywhere"
export const BOT_FAILED_ACTS = "mt-1 flex flex-wrap items-center gap-2"
export const BOT_CONN_NOTE = "m-0 mt-2 text-meta text-subtle-foreground"
