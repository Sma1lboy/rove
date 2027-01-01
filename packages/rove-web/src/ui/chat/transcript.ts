import { GROW } from "@sma1lboy/rove-ui/grow.ts"
import { AREA_ROUND, FIELD_EDGE } from "@sma1lboy/rove-ui/recipes.ts"
import { PENDING_BLOCK } from "@sma1lboy/rove-ui/stale.tsx"

const CHAT_INDENT = "pl-6"

export const CHAT = "group/chat relative flex min-h-0 min-w-0 flex-1 flex-col font-sans text-body"
export const CHAT_BAR = "flex flex-none flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 font-sans text-meta"
export const CHAT_EARLIER =
  "flex flex-none flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 font-sans text-body text-muted-foreground motion-safe:animate-fade-in"
export const CHAT_THREAD = "min-h-0 flex-1 select-text overflow-x-hidden overflow-y-auto px-3 pb-3"
export const CHAT_THREAD_WIDE =
  "min-h-0 flex-1 select-text overflow-x-hidden overflow-y-auto px-[max(--spacing(3),calc((100%-var(--container-3xl))/2))] scroll-pt-[var(--chat-top,--spacing(11))] pt-[var(--chat-top,--spacing(11))] pb-36"
export const CHAT_THREAD_END = "grid grid-cols-1"
export const CHAT_FOLD_STILL = "[&::details-content]:transition-none!"
export const CHAT_THREAD_ROWS = "mt-auto min-w-0"
export const CHAT_DOCK_WIDTH = "max-w-[calc(var(--container-3xl)+--spacing(7))]"
export const CHAT_FLOAT = `pointer-events-none absolute inset-x-0 bottom-0 z-5 mx-auto flex w-full ${CHAT_DOCK_WIDTH} flex-col bg-[linear-gradient(transparent,var(--paper)_45%)] px-1 pt-6 pb-2 wide:has-[>[data-composer]:last-child]:pb-0 [&>*]:pointer-events-auto`
export const CHAT_FLOAT_STATUS =
  "group/status data-tool-seen:not-has-[[data-turn-extra]]:hidden relative -z-1 -mx-1 -mb-2 bg-paper pb-2 pl-[max(--spacing(3),calc((100%-var(--container-3xl))/2+--spacing(1)))] pr-[calc(max(--spacing(3),(100%-var(--container-3xl))/2+--spacing(1))+var(--thread-bar,0px))] before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6 before:bg-[linear-gradient(transparent,var(--paper))]"
export const CHAT_BAR_STATUS = "px-3"
export const CHAT_JUMP = "pointer-events-none relative z-5 flex h-0 flex-none items-end [&>*]:pointer-events-auto"
export const QUOTE_FLOAT =
  "invisible fixed top-0 left-0 z-51 flex gap-1 scale-[0.96] opacity-0 transition-[opacity,scale,visibility] duration-120 ease-in data-[side=bottom]:origin-top data-[side=top]:origin-bottom data-[open=true]:visible data-[open=true]:scale-100 data-[open=true]:opacity-100 data-[open=true]:ease-snap motion-reduce:transition-none"
export const QUOTE_BUTTON = "active:scale-97 touch:min-h-11 touch:px-4 touch:text-body"
export const CHAT_NOTE = "m-0 px-3 py-2 font-sans text-meta text-subtle-foreground"
export const CHAT_TAIL =
  "m-0 whitespace-pre-wrap px-3 pb-3 font-mono text-meta leading-[1.45] text-muted-foreground wrap-anywhere"

export const chatEntryClass = (o: { flash: boolean }): string =>
  `group/entry mt-3 border-l-2 py-0.5 pl-2 ${o.flash ? "border-primary bg-primary-soft" : "border-transparent"}`
export const CHAT_HEAD = "mb-0.5 flex items-center gap-2 font-sans text-meta"
export const chatWho = (role: string): string => (role === "user" ? "text-primary" : "text-muted-foreground")
export const CHAT_WHEN = "text-subtle-foreground"
export const chatTurnClass = (o: { flash: boolean; role: string }): string =>
  `group/entry relative -mx-2 mt-4 flex min-w-0 flex-col rounded-item px-2 py-0.5 first:mt-1 data-[lead=tool]:py-0 [[data-tp-part=notice]+&[data-lead=tool]]:mt-0.5 [[data-lead=tool]+&[data-lead=tool]]:mt-0.5 [[data-role=user]+&[data-lead=tool]]:mt-6 ${o.role === "user" || o.role === "other" ? "items-end" : "items-stretch"} ${o.flash ? "bg-primary-soft" : ""}`
const BOT_WIDTH = "group-data-bot/chat:w-fit group-data-bot/chat:max-w-[min(80%,35rem)]"
const BOT_BUBBLE = `${BOT_WIDTH} group-data-bot/chat:rounded-panel group-data-bot/chat:px-5 group-data-bot/chat:py-2`
const BUBBLE = `relative max-w-[88%] min-w-0 rounded-overlay bg-secondary px-4 py-2 [&_code]:bg-accent ${BOT_BUBBLE}`
const BOT_BUBBLE_INLINE_IN_BUBBLE_COLOURS =
  "group-data-bot/chat:[&_a]:text-inherit group-data-bot/chat:[&_:is(pre,code)]:border-transparent group-data-bot/chat:[&_:is(pre,code)]:bg-foreground/15 group-data-bot/chat:[&_:is(pre,code)]:text-inherit group-data-bot/chat:[&_:is(pre,code)_*]:text-inherit"
export const CHAT_BUBBLE = `${BUBBLE} group-data-bot/chat:bg-primary group-data-bot/chat:text-primary-foreground ${BOT_BUBBLE_INLINE_IN_BUBBLE_COLOURS}`
export const CHAT_BUBBLE_OTHER = `${BUBBLE} border-hairline border-border bg-card`
export const CHAT_FILES = "m-0 mt-1 flex max-w-[88%] list-none flex-wrap justify-end gap-1 p-0"
export const CHAT_VIA =
  "mb-1 flex w-fit max-w-full items-center gap-1 rounded-control bg-secondary px-3 py-0.5 font-sans text-meta text-muted-foreground"
export const CHAT_VIA_WHO = "truncate text-foreground"
export const CHAT_VIA_CHANNEL =
  "mb-1 flex w-fit max-w-full min-w-0 items-center gap-1 font-sans text-meta text-muted-foreground"
export const CHAT_SENT = "mt-1 flex items-center gap-1 font-sans text-meta text-subtle-foreground"
export const CHAT_SAID = "min-w-0 [[data-tp-part=thinking]+&]:mt-2"
export const CHAT_HELLO = `${chatTurnClass({ flash: false, role: "assistant" })} motion-safe:animate-char-in`
export const MD_RISE = "motion-safe:animate-stream-fade"
export const CHAT_DAY = "m-0 mt-5 mb-1 text-center font-sans text-meta text-subtle-foreground first:mt-0"
export const CHAT_BUBBLE_IN = `${CHAT_BUBBLE} origin-bottom-right motion-safe:animate-bubble-in`
export const REACTION =
  "grid size-5 flex-none place-items-center font-emoji text-[1.25rem] leading-none text-foreground select-none"
export const CHAT_REACTION = `pointer-events-none absolute -bottom-2.5 -left-3 z-1 ${REACTION}`
export const CHAT_REACTION_IN = `${CHAT_REACTION} origin-center motion-safe:animate-bubble-in`
export const chatSaidClass = (role: string, fresh: boolean): string =>
  role === "other" ? CHAT_BUBBLE_OTHER : role !== "user" ? CHAT_SAID : fresh ? CHAT_BUBBLE_IN : CHAT_BUBBLE
export const CHAT_FOOT =
  "absolute left-0 -bottom-5.5 z-1 flex opacity-0 group-hover/entry:opacity-100 focus-within:opacity-100 touch:static touch:mt-0.5 touch:-ml-3 touch:opacity-100"
export const CHAT_FOOT_MINE_TOUCH = "hidden touch:mt-0.5 touch:-mr-3 touch:flex"
export const CHAT_FOOT_MINE =
  "absolute right-0 -bottom-5.5 z-1 flex opacity-0 group-hover/entry:opacity-100 focus-within:opacity-100 touch:static touch:mt-0.5 touch:-mr-3 touch:opacity-100"
export const CHAT_FOOT_ACTION_TOUCH = "hidden touch:grid"

export const CHAT_ROW_DOTS = "inline-flex items-center gap-0.5 text-primary"
export const CHAT_ROW_DOT_PULSE = "block size-[3px] rounded-full bg-current motion-safe:animate-dot"
export const CHAT_ROW_STEP = "mt-0.5 first:mt-0"
export const CHAT_ROW_AFTER_SAID = "mt-2"
export const CHAT_LIVE = [
  "has-[>:is([data-tp-part=tool],[data-tp-part=live-note],[data-tp-part=entry]):first-child]:mt-4",
  "has-[>:is([data-tp-part=tool],[data-tp-part=live-note],[data-tp-part=entry]):first-child]:first:mt-1",
  "[[data-lead=tool]+&:has(>:is([data-tp-part=tool],[data-tp-part=live-note]):first-child)]:mt-0.5",
  "[&>[data-tp-part=entry]:first-child]:mt-0",
  "[&>[data-role=user]+:is([data-tp-part=tool],[data-tp-part=live-note])]:mt-4",
  "[&>[data-role=assistant]+:is([data-tp-part=tool],[data-tp-part=live-note])]:mt-1.5",
  "[&>[data-role=assistant]~:is([data-tp-part=tool],[data-tp-part=live-note])+[data-tp-part=entry]]:mt-4.5",
].join(" ")
export const CHAT_ROW_WHEN = "flex-none text-subtle-foreground tabular-nums"
export const CHAT_TOOL_NAME = "min-w-0 truncate text-muted-foreground"
export const CHAT_TOOL_TEXT = "min-w-0 flex-1 truncate"
export const CHAT_ROW_CUT = "min-w-0 truncate"
export const CHAT_FILE_START = "inline-block truncate align-bottom whitespace-pre"
export const CHAT_FILE_FOLDER = `${CHAT_FILE_START} [direction:rtl]`
export const CHAT_TOOL_TEXT_RUNNING = `${CHAT_TOOL_TEXT} bg-[linear-gradient(90deg,var(--muted)_0%,var(--muted)_35%,var(--ink)_50%,var(--muted)_65%,var(--muted)_100%)] bg-size-[300%_100%] bg-clip-text text-transparent motion-safe:animate-shimmer motion-reduce:text-muted-foreground`
export const CHAT_TOOL_FAILED = "flex-none text-destructive"
export const CHAT_TOOL_FULL =
  "m-0 mt-1 mb-1 max-h-60 overflow-auto rounded-sm border-hairline border-border bg-secondary px-2 py-2 font-mono text-meta leading-[1.45] whitespace-pre-wrap text-muted-foreground wrap-anywhere"

export const CHAT_FAILED = "mt-4 items-start py-1 font-sans text-foreground [&>[data-row-lead]]:mt-2"
export const CHAT_INTERRUPTED = "m-0 mt-4 font-sans text-meta text-subtle-foreground"
export const CHAT_EDIT_ADD = "text-diff-added"
export const CHAT_EDIT_DEL = "text-diff-removed"
export const CHAT_THINKING_PREVIEW = "min-w-0 flex-1 truncate italic"

export const chatNoticeClass = (o: { flash: boolean }): string =>
  `mt-4 [[data-tp-part=notice]+&]:mt-0.5 [[data-lead=tool]+&]:mt-0.5 ${o.flash ? "rounded-item bg-primary-soft" : ""}`
export const CHAT_NOTICE_BODY = "mb-1 font-sans text-body text-foreground"
export const chatNoticeStatus = (status: string): string =>
  `flex-none ${/fail|error|kill|cancel/i.test(status) ? "text-destructive" : /complet|succe|done|pass/i.test(status) ? "text-success" : "text-warning"}`

export const CHAT_COMPACTING =
  "mt-4 [[data-tp-part=notice]+&]:mt-0.5 [[data-lead=tool]+&]:mt-0.5 motion-safe:animate-fade-in"
export const chatCompactionClass = (o: { flash: boolean }): string =>
  `mt-4 flex min-w-0 items-center gap-2 rounded-item font-sans text-meta text-subtle-foreground before:h-px before:min-w-3 before:flex-1 before:bg-border after:h-px after:min-w-3 after:flex-1 after:bg-border ${o.flash ? "bg-primary-soft" : ""}`
export const CHAT_COMPACTION_TEXT = "min-w-0 truncate"
export const CHAT_COMPACTION_WHEN = "flex-none whitespace-nowrap text-subtle-foreground"

export const CHAT_IMAGE_OPEN =
  "cursor-zoom-in rounded-item p-0 transition-transform duration-120 ease-out active:scale-97 motion-reduce:transition-none motion-reduce:active:scale-none"
export const CHAT_IMAGE_OVERLAY =
  "overlay fixed inset-0 z-20 grid cursor-zoom-out place-items-center bg-(--scrim) motion-safe:animate-fade-in [&.is-leaving]:pointer-events-none [&.is-leaving]:animate-fade-out"
export const CHAT_IMAGE_DIALOG =
  "dialog static m-0 cursor-default border-0 bg-transparent p-0 motion-safe:animate-pop-in [.is-leaving_&]:animate-pop-out"
export const CHAT_IMAGE_FULL =
  "block max-h-[calc(100dvh-32px)] max-w-[calc(100vw-32px)] rounded-item object-contain shadow-dialog"
export const CHAT_IMAGES = "mt-1 flex flex-wrap gap-1"
export const CHAT_IMAGE =
  "block h-20 min-w-20 max-w-48 rounded-item border-hairline border-border/60 bg-secondary object-cover transition-colors duration-120 ease-out hover:border-border-strong motion-reduce:transition-none"
export const CHAT_IMAGE_READY = `${CHAT_IMAGE} motion-safe:animate-fade-in`
export const CHAT_IMAGE_LOADING = "block h-20 w-24 rounded-item bg-secondary motion-safe:animate-mark-pulse"
export const CHAT_IMAGE_FAILED =
  "inline-flex h-20 min-w-28 max-w-48 flex-col items-center justify-center gap-1 rounded-item bg-secondary px-2 text-center font-sans text-meta text-muted-foreground"
export const CHAT_IMAGE_FAILED_LABEL = "flex items-center gap-1 text-destructive [&_svg]:size-3.5 [&_svg]:flex-none"

export const CHAT_IMAGE_INLINE =
  "block h-40 w-auto min-w-20 max-w-full rounded-item border-hairline border-border/60 bg-secondary object-contain transition-colors duration-120 ease-out hover:border-border-strong motion-reduce:transition-none"
export const CHAT_IMAGE_INLINE_READY = `${CHAT_IMAGE_INLINE} motion-safe:animate-fade-in`
export const CHAT_IMAGE_INLINE_LOADING =
  "my-0.5 inline-block h-40 w-56 max-w-full rounded-item bg-secondary align-bottom motion-safe:animate-mark-pulse"
export const CHAT_IMAGE_INLINE_OPEN = `${CHAT_IMAGE_OPEN} my-0.5 inline-block max-w-full align-bottom`
export const CHAT_IMAGE_EXTERNAL =
  "my-0.5 inline-flex h-40 w-56 max-w-full flex-col items-center justify-center gap-2 rounded-item bg-secondary px-3 text-center align-bottom font-sans text-meta text-muted-foreground transition-colors duration-120 ease-out hover:bg-selected hover:text-foreground motion-reduce:transition-none [&_svg]:flex-none"
export const CHAT_IMAGE_EXTERNAL_HOST = "max-w-full truncate"
export const CHAT_IMAGE_EXTERNAL_LOAD = "text-primary"

export const CHAT_IMAGE_LARGE =
  "block max-h-80 max-w-full rounded-item border-hairline border-border/60 bg-secondary object-contain transition-colors duration-120 ease-out hover:border-border-strong motion-reduce:transition-none"
export const CHAT_IMAGE_LARGE_READY = `${CHAT_IMAGE_LARGE} motion-safe:animate-fade-in`
export const CHAT_IMAGE_LARGE_LOADING =
  "block h-40 w-56 max-w-full rounded-item bg-secondary motion-safe:animate-mark-pulse"
export const CHAT_IMAGE_LARGE_FAILED =
  "inline-flex h-28 min-w-40 max-w-full flex-col items-center justify-center gap-2 rounded-item bg-secondary px-3 text-center font-sans text-meta text-muted-foreground"

export const MD = "leading-[1.5] select-text wrap-anywhere"
export const MD_P = "m-0 mb-2 whitespace-pre-wrap last:mb-0"
export const MD_H = "m-0 mt-3 mb-2 font-semibold first:mt-0"
export const MD_LIST = `m-0 mb-2 flex flex-col gap-0.5 ${CHAT_INDENT} last:mb-0`
export const MD_QUOTE = "m-0 mb-2 border-l-2 border-border pl-2 whitespace-pre-wrap text-muted-foreground last:mb-0"
export const MD_PRE =
  "m-0 mb-2 overflow-x-auto rounded-sm border-hairline border-border bg-secondary px-2 py-2 font-mono text-meta leading-[1.45] last:mb-0 supports-[selector(::-webkit-scrollbar)]:overflow-x-scroll supports-[selector(::-webkit-scrollbar)]:pt-2 supports-[selector(::-webkit-scrollbar)]:pb-0 touch:overflow-x-auto touch:py-2 touch:whitespace-pre-wrap touch:wrap-anywhere"
export const MD_PRE_BOX = "group/code mb-2 flex items-start gap-0.5 last:mb-0 touch:flex-col touch:items-stretch"
export const MD_PRE_COPY =
  "touch:size-8 touch:-my-1 touch:self-end opacity-0 group-hover/code:opacity-100 focus-visible:opacity-100 data-copied:opacity-100 touch:opacity-100"
export const MD_DIAGRAM_OPEN = "block w-fit max-w-full cursor-zoom-in"
export const MD_DIAGRAM =
  "block h-auto max-h-96 w-auto max-w-full rounded-item border-hairline border-border/60 object-contain"
export const MD_DIAGRAM_FILE = "block h-auto max-w-full"
export const MD_DIAGRAM_RISE = "motion-safe:animate-fade-in"
export const MD_DIAGRAM_TOOLS = "flex flex-none flex-col gap-0.5 touch:flex-row touch:self-end"
export const MD_DIAGRAM_NOTE = "m-0 -mt-1 mb-2 text-meta text-muted-foreground last:mb-0"
export const MD_CODE = "rounded-xs bg-secondary px-1 font-mono text-meta"
export const MD_TEX_BLOCK = "block max-w-full overflow-x-auto overflow-y-hidden py-2 [&_.katex-display]:m-0"
export const MD_TEX_SOURCE = "text-[0px] select-all"
export const MD_TEX_SOURCE_BLOCK = "block whitespace-pre-wrap text-[0px] leading-[0] select-all"
export const MD_LINK = "text-primary underline"
export const MD_TABLE =
  "mb-2 block w-fit max-w-full overflow-x-auto border-collapse text-meta wrap-break-word last:mb-0 [&_a]:wrap-anywhere"
export const MD_CELL =
  "min-w-16 border-hairline border-border px-2 py-1 text-left align-top [th&]:whitespace-nowrap [th&]:bg-secondary [th&]:font-semibold"
export const MD_RULE = "my-2 border-0 border-t border-border"

export const CARD =
  "@container m-0 mb-2 flex w-full min-w-0 flex-col gap-2 rounded-panel outline-hairline outline-border bg-secondary p-4 font-sans last:mb-0"
export const CARD_LIVE = `${CARD} motion-safe:animate-fade-in`
export const CARD_HEAD = "flex min-h-7 min-w-0 items-start justify-between gap-2 @max-[22rem]:flex-col"
export const CARD_TITLE = "m-0 line-clamp-2 min-w-0 flex-1 self-center text-title font-semibold @max-[22rem]:self-start"

export const CARD_TITLE_PENDING = `my-2 h-3 w-32 flex-none self-center @max-[22rem]:self-start ${PENDING_BLOCK}`
export const CARD_UNIT = "ml-2 font-normal text-meta text-subtle-foreground"
export const CARD_BODY = "h-56 min-w-0 @min-[36rem]:h-72"
export const CARD_NOTE = "m-0 mb-2 font-sans text-meta text-subtle-foreground last:mb-0"
export const CHART_AXIS = "font-sans text-meta leading-none text-subtle-foreground tabular-nums whitespace-nowrap"
export const CARD_TEXT = "m-0 text-body wrap-anywhere"
export const DIAGRAM = "mt-2 flex min-w-0 flex-col gap-2"
export const DIAGRAM_LIVE = `${DIAGRAM} *:motion-safe:animate-fade-in`
const DIAGRAM_BOX_BASE = "min-w-0 rounded-item px-3 py-2 text-center"
export const DIAGRAM_BOX = `${DIAGRAM_BOX_BASE} bg-background`
export const DIAGRAM_BOX_FIRST = `${DIAGRAM_BOX_BASE} bg-primary-soft`
export const DIAGRAM_GROUP =
  "grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 py-1 @max-[22rem]:grid-cols-1 @min-[30rem]:grid-cols-3 @min-[40rem]:grid-cols-4"
export const DIAGRAM_ITEM = "min-w-0"
export const DIAGRAM_TITLE = "m-0 text-title font-semibold wrap-anywhere"
export const DIAGRAM_TEXT = "m-0 mt-0.5 text-body text-subtle-foreground wrap-anywhere"
export const DIAGRAM_ARROW = "self-center text-subtle-foreground"
export const CARD_FOOT = "flex min-w-0 flex-wrap items-center gap-2"
export const CARD_FRAME =
  "block w-full border-none bg-transparent transition-[height] duration-120 motion-reduce:transition-none"
export const CARD_SEND_PREVIEW = "min-w-0 flex-1 basis-40 text-meta text-subtle-foreground line-clamp-2"
export const CARD_FOOT_ERROR = "text-meta text-destructive"
export const CARD_STEPS_ONE = "flex min-w-0 flex-col gap-2"
export const CARD_STEPS_ALL = "flex min-w-0 flex-col gap-3"
export const CARD_STEP = "flex min-w-0 flex-col gap-1 text-body"
export const CARD_STEP_ROOM = "min-h-16"
export const CARD_STEP_TITLE = "m-0 flex min-w-0 items-baseline gap-2 text-title font-semibold"
export const CARD_STEP_NO = "flex-none font-mono text-meta font-normal text-subtle-foreground tabular-nums"
export const CARD_DRAFT =
  "min-h-24 rounded-item border-hairline border-border bg-background px-3 py-2 text-body select-text"
export const CARD_DRAFT_SUBJECT = "m-0 mb-2 border-b border-border pb-2 font-semibold"
export const CARD_DRAFT_TEXT = "m-0 whitespace-pre-wrap wrap-anywhere"
export const CHART_GRID = "grid h-full grid-cols-[2.5rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_1rem] gap-x-2 gap-y-2"
export const CHART_HIT = "min-w-0 flex-1 hover:bg-foreground/6 aria-[describedby]:bg-foreground/6"
export const CHART_LEGEND = "flex min-h-4 flex-wrap gap-x-3 gap-y-1 text-meta text-muted-foreground"

export const LIVE_ITEM = "m-0 mb-1 flex min-w-0 gap-2"
export const LIVE_ITEM_MARK = "flex-none font-mono text-subtle-foreground tabular-nums"
export const LIVE_RESULT =
  "m-0 mt-0.5 line-clamp-4 whitespace-pre-wrap font-mono text-meta text-subtle-foreground wrap-anywhere"
export const LIVE_DIFF =
  "m-0 mt-1 mb-1 max-h-72 overflow-auto rounded-sm border-hairline border-border bg-secondary py-1 font-mono text-meta leading-[1.45] whitespace-pre"
export const LIVE_DIFF_NO = "mr-2 inline-block min-w-7 select-none text-right text-subtle-foreground"
export const liveDiffLine = (kind: "add" | "del" | "ctx"): string =>
  `block px-2 ${kind === "add" ? "bg-diff-added-bg text-diff-added" : kind === "del" ? "bg-diff-removed-bg text-diff-removed" : "text-muted-foreground"}`
export const LIVE_STATUS_TEXT =
  "min-w-0 flex-1 truncate bg-[linear-gradient(90deg,var(--muted)_0%,var(--muted)_35%,var(--ink)_50%,var(--muted)_65%,var(--muted)_100%)] bg-size-[300%_100%] bg-clip-text text-transparent motion-safe:animate-shimmer motion-reduce:text-muted-foreground"
export const LIVE_STATUS_UNSEEN = "group-data-tool-seen/status:hidden"
export const LIVE_STATUS_ROW_SEEN =
  "group-data-tool-seen/status:pl-6 group-data-tool-seen/status:[&>[data-row-lead]]:hidden"
export const LIVE_STATUS_COUNTS = "flex flex-none gap-2"
export const LIVE_STATUS_PLAN_QUIET = "narrow:hidden"
export const LIVE_STATUS_QUIET = "flex-none text-warning tabular-nums"

export const LIVE_MENU = `mt-3 flex flex-col gap-1 rounded-panel outline-hairline outline-border bg-secondary p-2 ${BOT_WIDTH} group-data-bot/chat:bg-card group-data-bot/chat:min-w-[min(100%,22rem)] group-data-bot/chat:p-3`
export const LIVE_MENU_TABS =
  "mx-1 my-1 min-w-0 group-data-bot/chat:mt-0 group-data-bot/chat:mx-2 group-data-bot/chat:mb-2"
export const LIVE_MENU_TAB_ROW = "flex-nowrap! overflow-x-auto touch:[scrollbar-width:none] touch:[&_[role=tab]]:px-1"
export const LIVE_MENU_HEAD = "flex items-start gap-1"
export const LIVE_MENU_SKIP = "ml-auto mr-px flex-none narrow:mr-0"
export const LIVE_MENU_TITLE =
  "m-0 min-w-0 flex-1 wrap-anywhere px-2 pt-1 pb-0.5 font-semibold group-data-bot/chat:pb-2"
export const LIVE_MENU_OPTION =
  "flex min-w-0 flex-none cursor-pointer items-start gap-2 rounded-item px-2 py-2 text-left hover:bg-accent active:bg-selected active:scale-99 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring touch:min-h-11 touch:items-center"
export const LIVE_MENU_OWN = "flex min-w-0 items-end gap-2 px-2 py-1"
export const LIVE_MENU_FIELD = `${GROW} [--field-max:10rem] min-w-0 flex-1 resize-none ${AREA_ROUND} ${FIELD_EDGE} bg-background px-3 py-2 font-sans text-foreground placeholder:text-subtle-foreground focus-visible:outline-none touch:min-h-10 touch:text-display`
export const LIVE_MENU_BADGE =
  "hidden size-6 flex-none place-items-center rounded-full bg-accent font-sans text-meta font-semibold text-muted-foreground group-data-bot/chat:grid"
export const LIVE_MENU_GO = "ml-auto flex h-[1lh] flex-none items-center text-subtle-foreground touch:h-auto"
export const LIVE_MENU_TEXT = "flex min-w-0 flex-1 flex-col items-start gap-0.5 group-data-bot/chat:pt-0.5"
export const LIVE_MENU_DETAIL = "text-meta text-muted-foreground"
export const LIVE_MENU_BODY =
  "m-0 max-h-40 overflow-y-auto px-2 pb-1 font-mono text-meta whitespace-pre-wrap text-muted-foreground wrap-anywhere"
export const LIVE_MENU_LABEL = "flex min-w-0 items-center gap-2"
export const liveCheck = (on: boolean): string =>
  `inline-block size-3 flex-none rounded-xs border-hairline ${on ? "border-primary bg-primary" : "border-border-strong"}`
export const chatBubble = (queued: boolean): string => (queued ? `${CHAT_BUBBLE} opacity-60` : CHAT_BUBBLE)
export const LIVE_WORD = "motion-safe:animate-fade-in"
export const LIVE_THOUGHT =
  "m-0 mt-1 mb-1 whitespace-pre-wrap font-mono text-meta text-subtle-foreground italic wrap-anywhere"
export const CHAT_LOADING =
  "m-auto flex items-center text-subtle-foreground motion-safe:animate-[fade-in_200ms_ease-out_300ms_both]"
export const CHAT_ARRIVED = "motion-safe:animate-fade-in"
export const CHAT_UNSENT = "mt-1 flex max-w-full items-center gap-2 text-meta text-destructive"
export const CHAT_IMAGE_TINY =
  "block size-5 flex-none rounded-xs bg-accent object-cover outline-hairline -outline-offset-1 outline-border"

const VIEWER_BUTTON = String.raw`[&_.yarl\_\_button]:grid! [&_.yarl\_\_button]:size-9! [&_.yarl\_\_button]:touch:size-11! [&_.yarl\_\_button]:flex-none! [&_.yarl\_\_button]:place-items-center! [&_.yarl\_\_button]:rounded-icon! [&_.yarl\_\_button]:border-none! [&_.yarl\_\_button]:bg-transparent! [&_.yarl\_\_button]:shadow-none! [&_.yarl\_\_button]:p-0! [&_.yarl\_\_button]:text-foreground! [&_.yarl\_\_button]:filter-none! [@media(hover:hover)]:[&_.yarl\_\_button:hover:not(:disabled)]:bg-accent! [&_.yarl\_\_button svg]:[filter:drop-shadow(0_0_2px_var(--background))_drop-shadow(0_0_2px_var(--background))]! [&_.yarl\_\_button:disabled]:cursor-default! [&_.yarl\_\_button:disabled]:opacity-35! [&_.yarl\_\_button:focus-visible]:outline! [&_.yarl\_\_button:focus-visible]:outline-1! [&_.yarl\_\_button:focus-visible]:outline-offset-2! [&_.yarl\_\_button:focus-visible]:outline-ring!`
const VIEWER_TOOLBAR = String.raw`[&_.yarl\_\_toolbar]:gap-2! [&_.yarl\_\_toolbar]:pt-[max(0.75rem,env(safe-area-inset-top))]! [&_.yarl\_\_toolbar]:pr-[max(0.75rem,env(safe-area-inset-right))]!`
const VIEWER_COUNTER = String.raw`[&_.yarl\_\_counter]:pt-[max(0.75rem,env(safe-area-inset-top))]! [&_.yarl\_\_counter]:pl-[max(1rem,env(safe-area-inset-left))]! [&_.yarl\_\_counter]:font-sans! [&_.yarl\_\_counter]:text-body! [&_.yarl\_\_counter]:leading-9! [&_.yarl\_\_counter]:touch:leading-11! [&_.yarl\_\_counter]:text-foreground! [&_.yarl\_\_counter]:tabular-nums! [&_.yarl\_\_counter]:[text-shadow:0_0_4px_var(--background),0_0_4px_var(--background)]!`
const VIEWER_ARROWS = String.raw`[&_.yarl\_\_navigation\_prev]:left-[max(0.75rem,env(safe-area-inset-left))]! [&_.yarl\_\_navigation\_next]:right-[max(0.75rem,env(safe-area-inset-right))]! [&_.yarl\_\_navigation\_prev]:max-[560px]:left-[calc(50%-3.25rem)]! [&_.yarl\_\_navigation\_next]:max-[560px]:right-[calc(50%-3.25rem)]! [&_.yarl\_\_navigation\_prev]:max-[560px]:top-auto! [&_.yarl\_\_navigation\_next]:max-[560px]:top-auto! [&_.yarl\_\_navigation\_prev]:max-[560px]:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]! [&_.yarl\_\_navigation\_next]:max-[560px]:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]! [&_.yarl\_\_navigation\_prev]:max-[560px]:transform-none! [&_.yarl\_\_navigation\_next]:max-[560px]:transform-none!`

const VIEWER_ROOM = String.raw`[&_.yarl\_\_slide]:pb-[calc(3.75rem+env(safe-area-inset-bottom))]! [&_.yarl\_\_slide]:max-[560px]:pb-[calc(8rem+env(safe-area-inset-bottom))]!`

export const IMAGE_VIEWER = `${VIEWER_BUTTON} ${VIEWER_TOOLBAR} ${VIEWER_COUNTER} ${VIEWER_ARROWS} ${VIEWER_ROOM}`
