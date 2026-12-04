import { PAGE } from "./page.ts"

export const UPDATE_VERSIONS = "select-text [&_b]:mr-2.5"
export const UPDATE_PAGE = `${PAGE} flex flex-col overflow-hidden`
export const UPDATE_SCROLL = "min-h-0 flex-1 overflow-y-auto"
export const UPDATE_OUTPUT =
  "my-2 max-h-[40vh] overflow-auto whitespace-pre-wrap wrap-anywhere rounded-sm bg-inset p-2 font-mono text-[length:var(--fs-meta)]"
export const UPDATE_STEPS = "my-2 flex max-w-90 gap-1"
export const updateStepClass = (state: "done" | "now" | "todo"): string =>
  `h-1 flex-1 rounded-full ${state === "done" ? "bg-accent" : state === "now" ? "bg-accent motion-safe:animate-mark-pulse" : "bg-line"}`
export const UPDATE_LOG_TOGGLE = "cursor-pointer select-none py-1 font-mono text-meta text-muted hover:text-ink"
export const RELEASE_NOTES = "[&_h2]:mx-0 [&_h2]:mt-3.5 [&_h2]:mb-1 [&_h2]:text-[length:var(--fs-body)]"
export const RELEASE_OTHER =
  "mt-4 [&>summary]:cursor-pointer [&>summary]:select-none [&>summary]:py-1 [&>summary]:text-meta [&>summary]:text-muted [&>summary]:hover:text-ink touch:[&>summary]:py-2.5"
export const RELEASE_OTHER_BODY = "mt-2"
export const RELEASE_BUMP = "mt-5 first:mt-0"
export const RELEASE_BUMP_HEAD = "mx-0 mt-0 mb-2 font-sans text-[length:var(--fs-body)] font-semibold text-accent"
export const RELEASE_SCOPE = "mt-4 first:mt-0"
export const RELEASE_SCOPE_HEAD = "mx-0 mt-0 mb-1.5 flex items-baseline gap-2"
export const RELEASE_SCOPE_TITLE = "font-mono text-meta font-semibold text-ink"
export const RELEASE_SCOPE_COUNT = "rounded-xs bg-inset px-1.5 font-mono text-meta font-normal text-muted"
export const WHATS_NEW_BODY = "max-h-[55vh] overflow-x-hidden overflow-y-auto"
export const WHATS_NEW_KEYS = "mr-auto text-[length:var(--fs-meta)]"
export const WHATS_NEW_SHEET_BODY =
  "flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto px-5 pt-1 pb-3 [&_p]:m-0"
export const WHATS_NEW_SHEET_FOOT = "flex flex-none px-3 pt-2"
export const RELEASE_MD =
  "text-[length:var(--fs-body)] leading-[1.55] select-text wrap-anywhere [&_ul]:m-0 [&_ul]:pl-4.5 [&_li+li]:mt-2 [&_p]:mx-0 [&_p]:mt-0 [&_p]:mb-2 [&_a]:text-accent [&_a]:underline [&_a]:underline-offset-2 [&_code]:rounded-sm [&_code]:bg-inset [&_code]:px-1 [&_code]:py-0 [&_code]:font-mono [&_code]:text-meta [&_code]:font-normal [&_code]:normal-nums"
export const RELEASE_HEADING = "mx-0 mt-3 mb-1.5 font-sans text-meta font-medium normal-nums text-muted first:mt-0"

export const WT_GROUP = "mt-3"
export const wtRowClass = (cursor: boolean): string => `rounded-sm px-2 py-1.25 ${cursor ? "bg-menu" : ""}`
export const WT_LINE = "flex items-baseline gap-2 text-[length:var(--fs-body)]"
export const WT_LINE_META = "flex items-baseline justify-between gap-2"
export const WT_BRANCH = "font-mono select-text"
export const WT_PATH = "truncate select-text"
export const WT_HINTS = "mt-4 text-[length:var(--fs-meta)]"
