import React, { useEffect, useState, useSyncExternalStore } from "react"
import { CSS_HOST } from "./css-host.ts"
import { CSS_PANEL } from "./css-panel.ts"
import { CSS_PHONE } from "./css-phone.ts"
import { CSS_SHELL } from "./css-shell.ts"

export type Locale = "en" | "zh"

const WORDS = {
  zh: {
    working: "跑着",
    waiting: "等你",
    review: "待审",
    moreLanes: "+{n} 条泳道",
    fewerLanes: "收起泳道",
    sessionsTab: "Sessions",
    lanesTab: "Swimlane",
    more: "更多",
    back: "返回列表",
    inbox: "收件箱",
    nextWait: "跳到下一个等你的会话",
    answer: "回答",
    recommended: "推荐",
    merged: "已合并",
    trouble: "异常",
    thought: "思考",
    landing: "待合",
    idle: "空闲",
    all: "全部",
    error: "出错",
    done: "完成",
    busy: "忙",
    search: "筛选会话 / 分支…",
    newSession: "+ New",
    active: "active",
    pulse: "FLEET PULSE",
    perMin: "次/分",
    dark: "暗",
    light: "亮",
    settings: "设置",
    foldRail: "收起/展开会话栏",
    read: "读文件",
    write: "写代码",
    bash: "跑命令",
    other: "其他工具",
    think: "思考",
    failed: "报错",
    lanes: "LANES",
    live: "LIVE",
    paused: "暂停",
    arcs: "✦ 派发连线",
    noLanes: "这个时间窗里没有会话在动 · 换个更长的时间窗试试",
    wave: "CONCURRENCY WAVE",
    waitWord: "wait",
    stream: "STREAM ▸",
    noStream: "还没有工具调用",
    send: "Send ↵",
    composer: "给当前 Agent 发指令…",
    waitDock: "这个会话在等你处理",
    toTerminal: "切到终端回复",
    working2: "正在工作…",
    emptyTranscript: "还没有对话记录 · 切到 Terminal 看实时输出",
    trace: "Trace",
    traceEmpty: "这个会话还没有工具调用",
    calls: "次调用",
    lanesUnit: "lanes",
    liveUnit: "live",
    ungrouped: "无项目",
    tip: "点击泳道块 → 打开这个会话",
    pages: "页面",
  },
  en: {
    working: "running",
    waiting: "waiting",
    review: "review",
    moreLanes: "+{n} more lanes",
    fewerLanes: "Fewer lanes",
    sessionsTab: "Sessions",
    lanesTab: "Swimlane",
    more: "More",
    back: "Back to the list",
    inbox: "Inbox",
    nextWait: "Jump to the next session waiting for you",
    answer: "Answer",
    recommended: "recommended",
    merged: "merged",
    trouble: "errors",
    thought: "Thought",
    landing: "landing",
    idle: "idle",
    all: "All",
    error: "error",
    done: "done",
    busy: "busy",
    search: "Filter sessions / branches…",
    newSession: "+ New",
    active: "active",
    pulse: "FLEET PULSE",
    perMin: "ops/m",
    dark: "Dark",
    light: "Light",
    settings: "Settings",
    foldRail: "Fold or unfold the session list",
    read: "Read",
    write: "Write",
    bash: "Command",
    other: "Other tool",
    think: "Thinking",
    failed: "Failed",
    lanes: "LANES",
    live: "LIVE",
    paused: "PAUSED",
    arcs: "✦ Handoffs",
    noLanes: "No session moved in this window · try a longer one",
    wave: "CONCURRENCY WAVE",
    waitWord: "wait",
    stream: "STREAM ▸",
    noStream: "No tool calls yet",
    send: "Send ↵",
    composer: "Tell this agent what to do…",
    waitDock: "This session is waiting for you",
    toTerminal: "Answer in the terminal",
    working2: "Working…",
    emptyTranscript: "No conversation yet · switch to Terminal for the live output",
    trace: "Trace",
    traceEmpty: "No tool calls in this session yet",
    calls: "calls",
    lanesUnit: "lanes",
    liveUnit: "live",
    ungrouped: "No project",
    tip: "Click a block to open its session",
    pages: "Pages",
  },
} as const

export type Words = (typeof WORDS)["en"]
export const words = (locale: string | undefined): Words => (locale === "zh" ? WORDS.zh : WORDS.en)

/** The package's one stylesheet; React keeps a single copy however many slots draw it. */
export function Css() {
  return (
    <style href="rove-theme-swimlane" precedence="default">
      {CSS_SHELL + CSS_PANEL + CSS_HOST + CSS_PHONE}
    </style>
  )
}

/** What a row status looks like here. */
export function statusLook(kind: string, w: Words): { cls: string; label: string } {
  switch (kind) {
    case "running":
      return { cls: "running", label: w.working }
    case "busy":
      return { cls: "running", label: w.busy }
    case "needs-input":
      return { cls: "waiting", label: w.waiting }
    case "attention":
      return { cls: "error", label: w.error }
    case "unseen":
      return { cls: "done", label: w.done }
    default:
      return { cls: "idle", label: w.idle }
  }
}

/** One colour and one mark per row status, wherever the package draws it. */
export const statusColor = (kind: string): string =>
  ({
    running: "var(--sw-success)",
    busy: "var(--sw-success)",
    "needs-input": "var(--sw-wait)",
    attention: "var(--sw-error)",
    unseen: "var(--sw-read)",
  })[kind] ?? "var(--sw-subtle)"
export const STATUS_GLYPH: Record<string, string> = { running: "", waiting: "⚡", error: "✕", done: "✓", idle: "·" }

/** A tool's name without an MCP server prefix: `mcp__x__Bash` reads as `Bash`. */
export const toolName = (name: string) => name.replace(/^mcp__.+?__/, "")

export type ToolKind = "read" | "write" | "bash" | "other"

/** A tool call's lane colour, from its name: engines name the same kinds of call differently. */
export function toolKind(name: string): ToolKind {
  const n = toolName(name).toLowerCase()
  if (/bash|shell|exec|command|run|terminal/.test(n)) return "bash"
  if (/edit|write|patch|create|notebook|replace|insert/.test(n)) return "write"
  if (/read|grep|glob|search|find|ls|list|view|fetch|open|cat/.test(n)) return "read"
  return "other"
}

export const KIND_GLYPH: Record<ToolKind | "think" | "wait" | "failed", string> = {
  read: "◎",
  write: "✎",
  bash: "$",
  other: "•",
  think: "✦",
  wait: "⚡",
  failed: "✕",
}

const GLYPH: Record<string, string> = { claude: "✱", codex: "◎", gemini: "✦" }

/** The built-in engine's mark; another engine shows its name's first letter. */
export const engineGlyph = (d: { readonly engineFamily?: string; readonly engineName?: string }): string =>
  (d.engineFamily && GLYPH[d.engineFamily]) || (d.engineName ?? "·").slice(0, 1).toUpperCase()

/** A ticking clock; `everyMs` apart. */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

export function span(ms: number): string {
  const m = Math.floor(ms / 60_000)
  if (m < 1) return `${Math.max(0, Math.floor(ms / 1000))}s`
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  return h < 48 ? `${h}h${m % 60 ? `${m % 60}m` : ""}` : `${Math.floor(h / 24)}d`
}

/** A call's duration as the mockup writes it: 1.8s, 42s, 3m 10s. */
export function took(ms: number): string {
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`
}

export function clock(at: number, seconds = false): string {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getHours())}:${p(d.getMinutes())}${seconds ? `:${p(d.getSeconds())}` : ""}`
}

export function tokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1000) return `${Math.round(n / 1000)}k`
  return String(n)
}

export const basename = (s: string) => s.split(/[\\/]/).filter(Boolean).pop() ?? s

/** One small store shared by every slot of the package (they load from one bundle): the centre's view. */
interface Store<T> {
  get: () => T
  set: (next: T) => void
  subscribe: (fn: () => void) => () => void
}

function store<T>(initial: T): Store<T> {
  let value = initial
  const subs = new Set<() => void>()
  return {
    get: () => value,
    set: (next: T) => {
      value = next
      for (const fn of subs) fn()
    },
    subscribe: (fn: () => void) => {
      subs.add(fn)
      return () => {
        subs.delete(fn)
      }
    },
  }
}

/** The package's own phone tab, as `onPackageView` names it. */
export const LANES = "swimlane"

export const centreView = store<"cards" | "terminal">("cards")
export const arcsOn = store(true)
export const panelTab = store("swimlane")
export const laneWindow = store(60 * 60_000)
export function useStore<T>(s: Store<T>): T {
  return useSyncExternalStore(s.subscribe, s.get, s.get)
}

/** Root attributes every component sets, so its palette follows the page's mode. */
export const root = (mode: string | undefined) => ({ "data-swl": mode === "light" ? "light" : "dark" })

export interface Session {
  readonly id: string
  readonly title: string
  readonly repo?: string
  readonly branch?: string
  readonly worktree?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineFamily?: string
  readonly engineColor?: string
  readonly model?: string
  readonly statusKind: string
  readonly since: number
  readonly diffStats?: { readonly files: number; readonly added: number; readonly removed: number }
  readonly pr?: { readonly number: number; readonly state: string }
  readonly parentId?: string
  readonly createdAt?: number
  readonly selected: boolean
  readonly onSelect: () => void
}

export interface Decision {
  readonly id: string
  readonly sessionId: string
  readonly question: string
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  readonly recommended?: string
  readonly at: number
  readonly onAnswer: (answer: { option: string } | { text: string }) => void
}

export interface Activity {
  readonly sessionId: string
  readonly kind: string
  readonly at: number
  readonly detail: string
  readonly summary?: string
  /** When the call's result came in. */
  readonly endedAt?: number
}

export const repoName = (repo: string | undefined) => (repo ? basename(repo) : "")
