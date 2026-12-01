/** Class recipes for the Chat tab (transcript-view.tsx, markdown-view.tsx). */

export const CHAT = "flex min-h-0 min-w-0 flex-1 flex-col font-sans text-body"
/** Find box and Export, above the thread. */
export const CHAT_BAR = "flex flex-none flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-1.5 font-mono text-meta"
export const CHAT_FIND = "min-w-0 flex-1 basis-32 py-1 text-meta"
export const CHAT_COUNT = "whitespace-nowrap text-muted"
export const CHAT_THREAD = "min-h-0 flex-1 overflow-y-auto px-3 pb-3"
export const CHAT_NOTE = "m-0 px-3 py-2 font-mono text-meta text-subtle"
export const CHAT_TAIL = "m-0 whitespace-pre-wrap px-3 pb-3 font-mono text-meta leading-[1.45] text-muted wrap-anywhere"

/** One message. `flash`: the one a palette hit or a find step just scrolled to. */
export const chatEntryClass = (o: { flash: boolean; current: boolean }): string =>
  `group/entry mt-3 rounded-sm border-l-2 py-0.5 pl-2.5 ${o.flash ? "border-accent bg-accent-soft" : o.current ? "border-line-active" : "border-transparent"}`
export const CHAT_HEAD = "mb-0.5 flex items-center gap-2 font-mono text-meta"
export const chatWho = (role: string): string => (role === "user" ? "text-accent" : "text-muted")
export const CHAT_WHEN = "text-subtle"
/**
 * One turn of the conversation. What the user sent is a tinted block at the right; what the agent said is prose on
 * the page. `flash` (a palette hit or a find step just scrolled here) and `current` wash the whole turn.
 */
export const chatTurnClass = (o: { flash: boolean; current: boolean; role: string }): string =>
  `group/entry relative -mx-1.5 mt-4 flex min-w-0 flex-col rounded-sm px-1.5 py-0.5 first:mt-1 ${o.role === "user" ? "items-end" : "items-stretch"} ${o.flash ? "bg-accent-soft" : o.current ? "bg-inset" : ""}`
export const CHAT_BUBBLE = "max-w-[88%] min-w-0 rounded-md bg-inset px-3 py-2 [&_code]:bg-hover"
/** Copy, under a turn's words. With a pointer it floats in the gap below while the turn is hovered; on touch, where nothing hovers, it has its own row. */
export const CHAT_FOOT =
  "absolute right-1 -bottom-5.5 z-1 flex opacity-0 group-hover/entry:opacity-100 focus-within:opacity-100 touch:static touch:mt-0.5 touch:opacity-100"
/** The bar's Export, at the end of the find box's row. */
export const CHAT_EXPORT = "flex-none"

/** A tool call: one line, muted, cut at the edge. */
export const CHAT_TOOL = "m-0 mt-1 flex min-w-0 items-baseline gap-2 font-mono text-meta text-subtle"
export const CHAT_TOOL_NAME = "flex-none text-muted"
export const CHAT_TOOL_TEXT = "min-w-0 flex-1 truncate"
export const CHAT_TOOL_FAILED = "flex-none text-error"
/** A call whose line was shortened: the line opens the whole argument under it. */
export const CHAT_TOOL_FOLD = "group/tool mt-1"
export const CHAT_TOOL_OPEN = `${CHAT_TOOL} mt-0 cursor-pointer list-none hover:text-muted focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus [&::-webkit-details-marker]:hidden`
export const CHAT_TOOL_FULL =
  "m-0 mt-1 mb-1 max-h-60 overflow-auto rounded-sm border-hairline border-line bg-inset px-2.5 py-1.5 font-mono text-meta leading-[1.45] whitespace-pre-wrap text-muted wrap-anywhere"

/** An edit's two sides, in the diff inks. */
export const CHAT_EDIT_ADD = "text-diff-added"
export const CHAT_EDIT_DEL = "text-diff-removed"
/** The engine's reasoning: quiet, italic, three lines at most. */
export const CHAT_THINKING = "m-0 mt-1 mb-1 line-clamp-3 font-mono text-meta text-subtle italic"

/** A harness notice: one quiet line (what it is, its status, its summary) that opens its fields. */
export const chatNoticeClass = (o: { flash: boolean; current: boolean }): string =>
  `group/notice mt-3 rounded-sm border-hairline px-2.5 py-1 ${o.flash ? "border-accent bg-accent-soft" : o.current ? "border-line-active bg-inset" : "border-line bg-inset"}`
export const CHAT_NOTICE_HEAD =
  "flex min-w-0 cursor-pointer list-none items-baseline gap-2 font-mono text-meta text-muted focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus [&::-webkit-details-marker]:hidden"
export const CHAT_NOTICE_KIND = "flex-none text-subtle"
export const CHAT_NOTICE_TEXT = "min-w-0 flex-1 truncate font-sans text-body text-ink"
/** The status in the colour of what it says: finished, failed, or still open. */
export const chatNoticeStatus = (status: string): string =>
  `flex-none ${/fail|error|kill|cancel/i.test(status) ? "text-error" : /complet|success|done|pass/i.test(status) ? "text-success" : "text-warning"}`

/** Several calls in one message: closed behind their count, so the words carry the thread. */
export const CHAT_FOLD = "group/fold mt-1.5"
export const CHAT_FOLD_SUMMARY =
  "flex cursor-pointer list-none items-baseline gap-1.5 font-mono text-meta text-subtle hover:text-muted focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus [&::-webkit-details-marker]:hidden"
export const CHAT_FOLD_CHEVRON = "inline-block flex-none group-open/fold:rotate-90"

/** Attached images: small previews under the words, each opening the full picture over the page. */
export const CHAT_IMAGE_OPEN = "cursor-zoom-in rounded-sm p-0"
export const CHAT_IMAGE_OVERLAY =
  "overlay fixed inset-0 z-20 grid cursor-zoom-out place-items-center bg-(--scrim) motion-safe:animate-fade-in [&.is-leaving]:pointer-events-none [&.is-leaving]:animate-fade-out"
export const CHAT_IMAGE_DIALOG = "dialog static m-0 cursor-default border-0 bg-transparent p-0"
export const CHAT_IMAGE_FULL =
  "block max-h-[calc(100dvh-32px)] max-w-[calc(100vw-32px)] rounded-sm object-contain shadow-dialog"
export const CHAT_IMAGES = "mt-1 flex flex-wrap gap-1.5"
export const CHAT_IMAGE =
  "block h-20 min-w-20 max-w-48 rounded-sm border-hairline border-line bg-inset object-cover hover:border-line-active"

/** Markdown. */
export const MD = "leading-[1.5] wrap-anywhere"
export const MD_P = "m-0 mb-2 whitespace-pre-wrap last:mb-0"
export const MD_H = "m-0 mt-3 mb-1.5 font-semibold first:mt-0"
export const MD_LIST = "m-0 mb-2 flex flex-col gap-0.5 pl-5 last:mb-0"
export const MD_QUOTE = "m-0 mb-2 border-l-2 border-line pl-2.5 whitespace-pre-wrap text-muted last:mb-0"
export const MD_PRE =
  "m-0 mb-2 overflow-x-auto rounded-sm border-hairline border-line bg-inset px-2.5 py-2 font-mono text-meta leading-[1.45] last:mb-0"
export const MD_CODE = "rounded-xs bg-inset px-1 font-mono text-meta"
export const MD_LINK = "text-accent underline"
export const MD_TABLE = "mb-2 block w-fit max-w-full overflow-x-auto border-collapse text-meta last:mb-0"
export const MD_CELL =
  "min-w-16 border-hairline border-line px-2.5 py-1 text-left align-top [th&]:whitespace-nowrap [th&]:bg-inset [th&]:font-semibold"
export const MD_RULE = "my-2 border-0 border-t border-line"

/** The live end: what the engine's screen shows now (screen-chat-view.tsx). */
export const LIVE_ITEM = "m-0 mb-1 flex min-w-0 gap-2"
export const LIVE_ITEM_MARK = "flex-none font-mono text-subtle tabular-nums"
export const LIVE_NOTE = "m-0 mt-2.5 font-mono text-meta text-subtle"
export const LIVE_RESULT =
  "m-0 mt-0.5 ml-3.5 line-clamp-4 whitespace-pre-wrap font-mono text-meta text-subtle wrap-anywhere"
export const LIVE_DIFF =
  "m-0 mt-1 mb-1 ml-3.5 max-h-72 overflow-auto rounded-sm border-hairline border-line bg-inset py-1 font-mono text-meta leading-[1.45] whitespace-pre"
export const LIVE_DIFF_NO = "mr-2 inline-block w-7 select-none text-right text-subtle"
export const liveDiffLine = (kind: "add" | "del" | "ctx"): string =>
  `block px-2 ${kind === "add" ? "bg-diff-added-bg text-diff-added" : kind === "del" ? "bg-diff-removed-bg text-diff-removed" : "text-muted"}`
/** A call's state: pulsing while it runs, then the colour of how it ended. */
export const toolDot = (state: "running" | "ok" | "failed"): string =>
  `inline-block size-1.5 flex-none self-center rounded-full ${state === "ok" ? "bg-line-active" : state === "failed" ? "bg-error" : "bg-accent motion-safe:animate-mark-pulse"}`
/** The engine's own status line: a light band sweeps it while the turn runs. */
export const LIVE_STATUS = "m-0 mt-4 flex min-w-0 items-center gap-2 font-mono text-meta"
export const LIVE_STATUS_TEXT =
  "min-w-0 truncate bg-[linear-gradient(90deg,var(--muted)_0%,var(--muted)_35%,var(--ink)_50%,var(--muted)_65%,var(--muted)_100%)] bg-size-[300%_100%] bg-clip-text text-transparent motion-safe:animate-shimmer motion-reduce:text-muted"

/** A choice the engine waits on: its question, then one row per option. */
export const LIVE_MENU = "mt-3 flex flex-col gap-1 rounded-md border-hairline border-line bg-inset p-1.5"
export const LIVE_MENU_TITLE = "m-0 px-2 pt-1 pb-0.5 font-semibold"
export const LIVE_MENU_OPTION =
  "flex min-w-0 cursor-pointer flex-col items-start gap-0.5 rounded-sm px-2 py-1.5 text-left hover:bg-hover active:scale-99 touch:min-h-11 touch:justify-center"
export const LIVE_MENU_DETAIL = "text-meta text-muted"
export const LIVE_MENU_BODY =
  "m-0 max-h-40 overflow-y-auto px-2 pb-1 font-mono text-meta whitespace-pre-wrap text-muted wrap-anywhere"
export const LIVE_MENU_LABEL = "flex min-w-0 items-center gap-2"
/** A multi-choice option's box: filled once ticked. */
export const liveCheck = (on: boolean): string =>
  `inline-block size-3 flex-none rounded-xs border-hairline ${on ? "border-accent bg-accent" : "border-line-active"}`
/** A message sent while the turn runs: the engine holds it until the turn ends. */
export const LIVE_QUEUED = "mb-0.5 font-mono text-meta text-subtle"
export const chatBubble = (queued: boolean): string => (queued ? `${CHAT_BUBBLE} opacity-60` : CHAT_BUBBLE)
