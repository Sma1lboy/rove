import { useEffect, useState, useSyncExternalStore } from "react"
import { CSS_CHROME } from "./css-chrome.ts"
import { CSS_HOST } from "./css-host.ts"
import { CSS_PANEL } from "./css-panel.ts"
import { CSS_PHONE } from "./css-phone.ts"

export type Mode = "dark" | "light"
export type Locale = "en" | "zh"

export interface Pr {
  readonly number: number
  readonly state: string
  readonly url?: string
  readonly checkState?: string
}
export interface Diff {
  readonly files: number
  readonly added: number
  readonly removed: number
}
export interface Session {
  readonly id: string
  readonly title: string
  readonly repo?: string
  readonly branch?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  readonly engineFamily?: string
  readonly model?: string
  readonly worktree?: string
  readonly statusKind: string
  readonly since: number
  readonly ahead?: number
  readonly diffStats?: Diff
  readonly pr?: Pr
  readonly baseRef?: string
  readonly createdAt?: number
  readonly selected: boolean
  readonly onSelect: () => void
}
export interface Commit {
  readonly sha: string
  readonly subject: string
  readonly at?: number
}
export interface Activity {
  readonly sessionId: string
  readonly kind: string
  readonly at: number
  readonly detail: string
  readonly summary?: string
  readonly endedAt?: number
}
export interface Ctx {
  readonly percent: number | null
  readonly used: number
  readonly window: number | null
}

const WORDS = {
  zh: {
    brandSub: "Branch Transit Control · 轨道调度",
    live: "LIVE",
    ledIdle: "全网静默 · 暂无新动态",
    ledRunning: (n: number) => `全网 ${n} 列运行中`,
    modeDark: "暗夜雷达",
    modeLight: "瓷釉灯箱",
    modeTitle: "切换瓷釉灯箱 / 暗夜调度雷达",
    fold: "线路栏",
    settings: "设置",
    inbox: "收件箱",
    lines: "LINES · 线路目录",
    linesCount: (n: number) => `${n} 条线`,
    newLine: "＋ 开辟新线路 · New Line",
    newHere: "在这个区开新线路",
    all: "全部",
    group: { working: "运行中", "waiting-on-you": "等你", attention: "告警", merged: "已并线" } as Record<
      string,
      string
    >,
    chip: { working: "跑着", "waiting-on-you": "等你", attention: "告警", merged: "并线" } as Record<string, string>,
    status: {
      run: "运行中",
      wait: "停站等你",
      err: "信号故障",
      done: "到站",
      idle: "回库待命",
      merged: "已并线",
    } as Record<string, string>,
    stubTime: "本态时长",
    stubTokens: "Tokens",
    stubDiff: "改动量",
    resets: "重置",
    lcdDir: (c: string) => `${c} 报站`,
    lcdNone: "尚无站点 · 分支未领先基线",
    placeholder: "向当前线路发送调度指令，回车发车…",
    placeholderShort: "发送调度指令…",
    depart: "发车 ↵",
    held: "信号待命 · 等你放行",
    emptyLog: "这条线路还没有对话记录",
    streaming: "Agent 正在运行",
    phLines: "线路",
    phCab: "驾驶室",
    phMap: "线路图",
    phBack: "‹ 线路",
    phMore: "视图 ▾",
    phNew: "＋ 新线路",
    phPick: "先在线路里选一条",
    phSearch: "搜索线路…",
    thought: "Thought",
    nLines: (n: number) => `${n} 行`,
    tabMap: "线路详图",
    tabNet: "全网总图",
    tabDiff: "车厢 Diff",
    tabFiles: "站内 Files",
    noPr: "无 PR 换乘",
    mapSign: (c: string, r: string) => `LINE ${c} · ${r} 线路详图`,
    netSign: (n: number) => `ROVE METRO · 全网 ${n} 线联调图`,
    toNet: "切换全网总图 ↗",
    toLine: "返回当前线路详图 ↙",
    legCommit: "Commit 站",
    legPr: "PR 换乘站",
    legTrain: "运行列车",
    legTrunk: "干线",
    siblings: "SIBLING LINES · 同仓并行线路（点击换乘）",
    bay: "WORKTREE BAY · ISOLATED",
    laying: "施工中",
    beaconWait: "◐ 停站等你",
    beaconErr: "⚠ 信号故障",
    prHub: (n: number) => `◎ 换乘站 PR #${n}`,
    openPr: "打开 PR ↗",
    noChecks: "暂无检查信号",
    filesHead: (n: number) => `本线改动 · ${n} 个文件`,
    noFiles: "分支相对基线没有改动",
    uncommitted: "未提交改动",
    earlier: (n: number) => `更早 ${n} 站`,
    noLog: "暂无调度记录",
    noSession: "选一条线路查看线路图",
    pickSession: "选择左侧的一条线路",
  },
  en: {
    brandSub: "Branch Transit Control",
    live: "LIVE",
    ledIdle: "All lines quiet",
    ledRunning: (n: number) => `${n} trains running`,
    modeDark: "Night radar",
    modeLight: "Enamel box",
    modeTitle: "Switch enamel lightbox / night radar",
    fold: "Lines",
    settings: "Settings",
    inbox: "Inbox",
    lines: "LINES",
    linesCount: (n: number) => `${n} lines`,
    newLine: "＋ Open a new line",
    newHere: "New line in this zone",
    all: "All",
    group: { working: "running", "waiting-on-you": "waiting", attention: "alerts", merged: "merged" } as Record<
      string,
      string
    >,
    chip: { working: "Run", "waiting-on-you": "Wait", attention: "Alert", merged: "Merged" } as Record<string, string>,
    status: {
      run: "running",
      wait: "waits for you",
      err: "signal fault",
      done: "arrived",
      idle: "in depot",
      merged: "merged",
    } as Record<string, string>,
    stubTime: "In state",
    stubTokens: "Tokens",
    stubDiff: "Changed",
    resets: "resets",
    lcdDir: (c: string) => `${c} stops`,
    lcdNone: "No stations yet · branch is not ahead",
    placeholder: "Send this line an instruction, Enter to depart…",
    placeholderShort: "Instruction…",
    depart: "Depart ↵",
    held: "Signal held · your call",
    emptyLog: "No conversation on this line yet",
    streaming: "Agent running",
    phLines: "Lines",
    phCab: "Cab",
    phMap: "Line map",
    phBack: "‹ Lines",
    phMore: "Views ▾",
    phNew: "＋ New line",
    phPick: "Pick a line first",
    phSearch: "Search lines…",
    thought: "Thought",
    nLines: (n: number) => `${n} lines`,
    tabMap: "Line map",
    tabNet: "Network",
    tabDiff: "Diff",
    tabFiles: "Files",
    noPr: "No PR interchange",
    mapSign: (c: string, r: string) => `LINE ${c} · ${r}`,
    netSign: (n: number) => `ROVE METRO · ${n} lines`,
    toNet: "Network map ↗",
    toLine: "Back to this line ↙",
    legCommit: "Commit",
    legPr: "PR interchange",
    legTrain: "Train",
    legTrunk: "trunk",
    siblings: "SIBLING LINES · same repo (click to transfer)",
    bay: "WORKTREE BAY · ISOLATED",
    laying: "laying",
    beaconWait: "◐ Waits for you",
    beaconErr: "⚠ Signal fault",
    prHub: (n: number) => `◎ Interchange PR #${n}`,
    openPr: "Open PR ↗",
    noChecks: "No check signals",
    filesHead: (n: number) => `Changed on this line · ${n} files`,
    noFiles: "No changes against the base",
    uncommitted: "uncommitted",
    earlier: (n: number) => `${n} earlier`,
    noLog: "No dispatches yet",
    noSession: "Pick a line to see its map",
    pickSession: "Pick a line on the left",
  },
}

export type Words = (typeof WORDS)["zh"]
export const words = (locale: string | undefined): Words => (locale === "en" ? WORDS.en : WORDS.zh) as Words

/** The four status groups the top bar and the rail filter count. */
export const GROUPS = ["working", "waiting-on-you", "attention", "merged"] as const
export const GROUP_SIG: Record<string, string> = {
  working: "run",
  "waiting-on-you": "wait",
  attention: "err",
  merged: "merged",
}

/** A tool's name without its MCP server prefix (`mcp__server__Bash` → `Bash`). */
export const toolName = (name: string): string => name.replace(/^mcp__.+?__/, "")

/** The mockup's engine glyphs, by the built-in engine a session runs. */
const GLYPHS: Record<string, string> = { claude: "✱", codex: "◎", gemini: "✦" }
export const glyph = (family: string | undefined): string => GLYPHS[family ?? ""] ?? "●"

/** A call's run time from its start and end (ms). */
export function took(from: number, to: number | undefined): string {
  if (!from || !to || to < from) return ""
  const ms = to - from
  return ms < 1000
    ? `${ms}ms`
    : ms < 60_000
      ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`
      : `${Math.round(ms / 60_000)}m`
}

/**
 * A session's signal from its real `statusKind` alone: the status class every pill, bullet and station shares.
 * A merged PR shows on its PR mark, not by repainting the state.
 */
export function signal(statusKind: string, _pr?: Pr): string {
  switch (statusKind) {
    case "running":
    case "busy":
      return "run"
    case "needs-input":
      return "wait"
    case "attention":
      return "err"
    case "unseen":
      return "done"
  }
  return "idle"
}
export const SIG_DOT: Record<string, string> = { run: "●", wait: "◐", err: "✕", done: "▣", idle: "○", merged: "◆" }
export const SIG_COLOR: Record<string, string> = {
  run: "var(--sw-run)",
  wait: "var(--sw-wait)",
  err: "var(--sw-err)",
  done: "var(--sw-info)",
  idle: "var(--sw-idle)",
  merged: "var(--sw-merged)",
}
export const prColor = (pr: Pr): string =>
  pr.state === "merged" ? "var(--sw-merged)" : pr.state === "open" ? "var(--sw-run)" : "var(--sw-wait)"

/** One stylesheet for the whole package; React keeps a single copy however many slots draw it. */
export function Style() {
  return (
    <style href="rove-theme-subway" precedence="default">
      {CSS_CHROME + CSS_PANEL + CSS_HOST + CSS_PHONE}
    </style>
  )
}

export const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
export const short = (ref: string | undefined): string =>
  !ref ? "base" : /^[0-9a-f]{12,}$/.test(ref) ? ref.slice(0, 7) : ref
export const pad2 = (n: number): string => String(n).padStart(2, "0")
export const hhmm = (ms: number): string => {
  const d = new Date(ms)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}
export function elapsed(since: number, now: number): string {
  if (!since) return "—"
  const s = Math.max(0, Math.round((now - since) / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h${pad2(Math.floor((s % 3600) / 60))}`
  return `${Math.floor(s / 86400)}d`
}
export const kfmt = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)

export function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

/**
 * Line codes as on a transit map: a letter per repo (its initial where free) and the session's place in that
 * repo, in the order of the session list. Every slot derives the same codes from the same list.
 */
export function lineCodes(sessions: readonly Session[] | undefined): Map<string, string> {
  const codes = new Map<string, string>()
  const letters = new Map<string, string>()
  const taken = new Set<string>()
  const letterFor = (repo: string): string => {
    let letter = letters.get(repo)
    if (!letter) {
      const pool = `${repo.toUpperCase().replace(/[^A-Z]/g, "")}ABCDEFGHIJKLMNOPQRSTUVWXYZ`
      letter = [...pool].find((c) => !taken.has(c)) ?? "Z"
      taken.add(letter)
      letters.set(repo, letter)
    }
    return letter
  }
  const counts = new Map<string, number>()
  for (const repo of zones(sessions)) letterFor(repo)
  // Numbered by age so a line keeps its code while the list re-sorts.
  const byAge = [...(sessions ?? [])].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
  for (const s of byAge) {
    const repo = s.repo ?? ""
    const letter = letterFor(repo)
    const n = (counts.get(repo) ?? 0) + 1
    counts.set(repo, n)
    codes.set(s.id, `${letter}${n}`)
  }
  return codes
}

/** Repos in the order the session list first names them: zone A, B, C… */
export function zones(sessions: readonly Session[] | undefined): string[] {
  return [...new Set((sessions ?? []).map((s) => s.repo ?? ""))]
}

/** The most common base among a set of sessions. */
export function commonBase(list: readonly Session[]): string | undefined {
  const tally = new Map<string, number>()
  for (const s of list) if (s.baseRef) tally.set(s.baseRef, (tally.get(s.baseRef) ?? 0) + 1)
  return [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
}

// The station the inspector shows, shared by the centre's stop strip and the panel's map.
let station: { taskId: string; at: number | "pr" } | null = null
const listeners = new Set<() => void>()
export function pickStation(taskId: string, at: number | "pr") {
  station = { taskId, at }
  for (const fn of listeners) fn()
}
export function useStation(taskId: string): number | "pr" | null {
  const snap = useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => station,
  )
  return snap?.taskId === taskId ? snap.at : null
}

/** Root attributes every slot's outer element carries, so the palette follows the mode. */
export const root = (mode: Mode | undefined, extra = "") => ({
  className: `sw ${extra}`.trim(),
  "data-m": mode === "light" ? "light" : "dark",
})

/** The LED board's line: the latest real event, else how many trains run. */
export function ledText(
  t: Words,
  sessions: readonly Session[] | undefined,
  activity: readonly Activity[] | undefined,
  running: number,
): { text: string; session?: Session } {
  const last = activity?.length ? activity[activity.length - 1] : undefined
  const session = last ? sessions?.find((s) => s.id === last.sessionId) : undefined
  if (!last) return { text: running > 0 ? `▶ ${t.ledRunning(running)}` : t.ledIdle }
  const what = [
    last.kind.startsWith("tool") ? toolName(last.detail) : last.detail || last.kind,
    last.summary && clip(last.summary, 60),
  ]
  const code = lineCodes(sessions).get(last.sessionId) ?? ""
  return {
    text: `▶ ${code} ${clip(session?.title ?? "", 28)} · ${what.filter(Boolean).join(" ")} · ${t.ledRunning(running)}`,
    session,
  }
}
