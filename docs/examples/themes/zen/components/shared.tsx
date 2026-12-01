import type React from "react"
import { useSyncExternalStore } from "react"
import { CSS_CENTER } from "./css-center.ts"
import { CSS_HOST } from "./css-host.ts"
import { CSS_PHONE } from "./css-phone.ts"
import { CSS_RIGHT } from "./css-right.ts"
import { CSS_SHELL } from "./css-shell.ts"

/** The package's one stylesheet; React keeps a single copy however many slots draw it. */
export function Css() {
  return (
    <style href="rove-theme-zen" precedence="default">
      {CSS_SHELL + CSS_CENTER + CSS_HOST + CSS_RIGHT + CSS_PHONE}
    </style>
  )
}

const WORDS = {
  zh: {
    all: "全部",
    needs: "等你",
    working: "运行中",
    ready: "就绪",
    idle: "空闲",
    error: "出错",
    merged: "已合并",
    decide: "等你",
    decideText: "这个问题要写字回答，在收件箱里回答。",
    focus: "专注",
    focusHint: "专注：淡出两侧栏，悬停时恢复",
    search: "检索会话、分支、目录…",
    new: "+ 新建",
    newIn: "新建会话于",
    inbox: "收件箱",
    settings: "设置",
    sessionsTab: "会话",
    sessionTab: "当前会话",
    more: "更多",
    dark: "深色",
    modeHint: "深色模式：开 / 关",
    rail: "侧栏",
    railHint: "收起 / 展开会话栏",
    transcript: "记录",
    terminal: "终端",
    compose: "给代理发消息…",
    fileChanged: "个文件有改动",
    filesChanged: "个文件有改动",
    uncommittedFiles: "个文件未提交",
    uncommittedFile: "个文件未提交",
    usage: "引擎额度",
    garden: "枯山水",
    gardenKey:
      "越靠里，越是刚有过动静 · 颜色 = 状态 · 波纹 = 引擎刚报了一件事（工具调用、回合结束）· 卵石 = 在外的子代理",
    lastActive: "上次动静",
    ctx: "上下文",
    uncommitted: "未提交",
    file: "个文件",
    files: "个文件",
    trace: "工具调用",
    current: "当前会话",
    global: "所有会话",
    noTrace: "还没有工具调用。",
  },
  en: {
    all: "All",
    needs: "Needs you",
    working: "Running",
    ready: "Ready",
    idle: "Idle",
    error: "error",
    merged: "merged",
    decide: "Needs you",
    decideText: "This one takes a written answer: answer it in the Inbox.",
    focus: "focus",
    focusHint: "Focus: dim the side columns, back on hover",
    search: "Search sessions, branches, folders…",
    new: "+ New",
    newIn: "New session in",
    inbox: "Inbox",
    settings: "Settings",
    sessionsTab: "Sessions",
    sessionTab: "Session",
    more: "More",
    dark: "dark",
    modeHint: "Dark mode: on / off",
    rail: "rail",
    railHint: "Fold / unfold the session rail",
    transcript: "Transcript",
    terminal: "Terminal",
    compose: "Message the agent…",
    fileChanged: "file changed",
    filesChanged: "files changed",
    uncommittedFiles: "files uncommitted",
    uncommittedFile: "file uncommitted",
    usage: "Engine quota",
    garden: "Garden",
    gardenKey:
      "Closer in = active more recently · colour = state · ripple = the engine just reported something (a tool call, a turn ending) · pebble = a subagent out",
    lastActive: "last active",
    ctx: "Context",
    uncommitted: "Uncommitted",
    file: "file",
    files: "files",
    trace: "Tool calls",
    current: "This session",
    global: "Every session",
    noTrace: "No tool calls yet.",
  },
}

export type Words = (typeof WORDS)["en"]
export const words = (locale: string | undefined): Words => (locale === "zh" ? WORDS.zh : WORDS.en)

/** The status filter's four buckets: every session is in one, named by its `state`. */
export const STATES = ["needs", "working", "ready", "idle"] as const
export type State = (typeof STATES)[number]

/** A Rove from before the states hands a session no `state`: read it off what the engine is doing. */
export const stateOf = (state: State | undefined, statusKind: string): State =>
  state ?? (statusKind === "running" || statusKind === "busy" ? "working" : statusKind === "idle" ? "idle" : "needs")

/** One ink per state, the same in the filters, the rows and the header. */
export const STATE_INK: Record<State, string> = {
  needs: "var(--z-wait)",
  working: "var(--z-ok)",
  ready: "var(--info)",
  idle: "var(--z-ink3)",
}

/** The stylesheet's name for how a session draws (dot, title weight, tag ink): its state, an error apart. */
const LOOK: Record<State, string> = { needs: "waiting", working: "running", ready: "done", idle: "idle" }
export const look = (state: State, statusKind: string): string => (statusKind === "attention" ? "error" : LOOK[state])

/** A session's state in the words every part of the page uses: the top bar's word, and "error" after it for one that stopped on one. */
export function stateLabel(w: Words, state: State, statusKind: string): string {
  return statusKind === "attention" ? `${w[state]} · ${w.error}` : w[state]
}

/** The state as a tag: its word in its ink, and "error" in red after it for a session that stopped on one. */
export function StateTag({ w, state, statusKind }: { w: Words; state: State; statusKind: string }) {
  return (
    <>
      <span style={{ color: STATE_INK[state] }}>{w[state]}</span>
      {statusKind === "attention" && <span style={{ color: "var(--z-err)" }}> · {w.error}</span>}
    </>
  )
}

/** The ink a session draws in: its state's, an error in red. */
export const sessionInk = (state: State, statusKind: string): string =>
  statusKind === "attention" ? "var(--z-err)" : STATE_INK[state]

/** The engine's breathing dot: its core and halo animate by status. */
export function Dot({ status, color }: { status: string; color?: string }) {
  return (
    <span className="zen-dot" data-status={status} style={{ "--zc": color ?? "var(--z-ink3)" } as React.CSSProperties}>
      <span className="zen-core" />
      <span className="zen-halo" />
    </span>
  )
}

/** A tool's short name: an MCP tool's last segment (`mcp__server__Bash` → `Bash`). */
export const verb = (name: string): string => name.split("__").pop() || name

export const hm = (at: number): string => {
  if (!at) return ""
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

/** A span in its largest unit: 14m, 3h, 2d. */
export function span(ms: number): { n: string; u: string } {
  if (ms < 60_000) return { n: String(Math.max(1, Math.round(ms / 1000))), u: "s" }
  const m = Math.max(0, Math.round(ms / 60000))
  if (m < 60) return { n: String(m), u: "m" }
  const h = Math.round(m / 60)
  if (h < 48) return { n: String(h), u: "h" }
  return { n: String(Math.round(h / 24)), u: "d" }
}

export const kilo = (n: number): { n: string; u: string } =>
  n >= 1000 ? { n: (n / 1000).toFixed(n >= 100000 ? 0 : 1), u: "k" } : { n: String(n), u: "" }

/** The centre's two views: the conversation as type, or Rove's terminal. Shared by the header and the body. */
let view: "transcript" | "terminal" =
  (typeof localStorage !== "undefined" && (localStorage.getItem("zen.view") as "terminal" | null)) || "transcript"
const listeners = new Set<() => void>()
export function setView(next: "transcript" | "terminal") {
  view = next
  try {
    localStorage.setItem("zen.view", next)
  } catch {}
  for (const fn of listeners) fn()
}
export function useView() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => view,
  )
}
