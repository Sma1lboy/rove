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
    working: "跑着",
    "waiting-on-you": "等你",
    "ready-for-review": "待审",
    attention: "出错",
    merged: "已合并",
    thought: "思考",
    decide: "待确认",
    decideText: "这个问题要写字回答，在收件箱里回答。",
    focus: "静",
    focusHint: "专注：淡出两侧栏，悬停时恢复",
    landing: "落地",
    idle: "空闲",
    unknown: "其他",
    search: "检索会话、分支、目录…",
    new: "+ 新建",
    newIn: "新建会话于",
    inbox: "收件",
    settings: "设置",
    settingsShort: "设",
    sessionsTab: "会话",
    gardenTab: "枯山水 · 观测",
    more: "更多",
    toPaper: "纸",
    toInk: "墨",
    modeHint: "切换宣纸 / 墨夜",
    rail: "栏",
    railHint: "收起 / 展开会话栏",
    sessions: "会话",
    transcript: "对话",
    terminal: "终端",
    send: "↵ 发送",
    compose: "输入指令或回应代理，回车发送…",
    earlier: "更早的",
    empty: "这个会话还没有对话。",
    loading: "读取对话…",
    tool: "调用",
    you: "你",
    st_running: "运行中",
    st_waiting: "等你回复",
    st_error: "异常中断",
    st_done: "回合结束",
    st_idle: "静置",
    st_busy: "处理中",
    st_merged: "已合并",
    tag_waiting: "等你",
    tag_error: "出错",
    tag_done: "完成",
    tag_busy: "处理",
    filesWaiting: "文件改动",
    usage: "引擎额度",
    garden: "枯山水 · 会话场",
    breathing: "息动",
    waitingN: "待应",
    clickStone: "点击石点切换会话",
    elapsed: "耗时",
    ctx: "上下文",
    lines: "改动行",
    trace: "足迹 · Trace",
    current: "当前",
    global: "全局",
    noTrace: "还没有工具调用。",
    ago: "前",
    noUsage: "暂无额度读数",
  },
  en: {
    all: "All",
    working: "Running",
    "waiting-on-you": "Waiting",
    "ready-for-review": "Review",
    attention: "Error",
    merged: "Merged",
    thought: "Thinking",
    decide: "Waiting on you",
    decideText: "This one takes a written answer: answer it in the Inbox.",
    focus: "focus",
    focusHint: "Focus: dim the side columns, back on hover",
    landing: "Landing",
    idle: "Idle",
    unknown: "Other",
    search: "Search sessions, branches, folders…",
    new: "+ New",
    newIn: "New session in",
    inbox: "Inbox",
    settings: "Settings",
    settingsShort: "settings",
    sessionsTab: "Sessions",
    gardenTab: "Garden",
    more: "More",
    toPaper: "paper",
    toInk: "ink",
    modeHint: "Switch washi / sumi",
    rail: "rail",
    railHint: "Fold / unfold the session rail",
    sessions: "sessions",
    transcript: "Transcript",
    terminal: "Terminal",
    send: "↵ send",
    compose: "Type an instruction or answer the agent, Enter to send…",
    earlier: "earlier",
    empty: "This session has no conversation yet.",
    loading: "Reading the conversation…",
    tool: "call",
    you: "you",
    st_running: "running",
    st_waiting: "waiting for you",
    st_error: "stopped",
    st_done: "turn done",
    st_idle: "at rest",
    st_busy: "busy",
    st_merged: "merged",
    tag_waiting: "you",
    tag_error: "error",
    tag_done: "done",
    tag_busy: "busy",
    filesWaiting: "files changed",
    usage: "Engine quota",
    garden: "Dry garden · sessions",
    breathing: "running",
    waitingN: "waiting",
    clickStone: "Click a stone to open its session",
    elapsed: "Elapsed",
    ctx: "Context",
    lines: "Lines",
    trace: "Trace",
    current: "This",
    global: "All",
    noTrace: "No tool calls yet.",
    ago: "ago",
    noUsage: "No quota readings",
  },
}

export type Words = (typeof WORDS)["en"]
export const words = (locale: string | undefined): Words => (locale === "zh" ? WORDS.zh : WORDS.en)

/** Rove's row status as the mockup's five: running, waiting, error, done (a finished turn), idle, merged. */
export function zenStatus(kind: string, prState?: string): string {
  if (kind === "running") return "running"
  if (kind === "needs-input") return "waiting"
  if (kind === "attention") return "error"
  if (kind === "unseen") return "done"
  if (kind === "busy") return "busy"
  if (prState === "merged") return "merged"
  return "idle"
}

/** One ink per state, the same in the rail, the header, the filters and the garden caption. */
export const STATE_INK: Record<string, string> = {
  running: "var(--z-ok)",
  waiting: "var(--z-wait)",
  error: "var(--z-err)",
  done: "var(--info)",
  busy: "var(--z-ink3)",
  idle: "var(--z-ink3)",
  merged: "var(--z-ink4)",
}

export function statusWord(w: Words, status: string): string {
  return (w as Record<string, string>)[`st_${status}`] ?? w.st_idle
}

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

/** A span as the mockup writes it: 14m, 3h, 2d. */
export function span(ms: number): { n: string; u: string } {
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
