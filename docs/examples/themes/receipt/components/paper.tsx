import React, { useSyncExternalStore } from "react"

/** A row status as the stamp prints it: class picks the ink, `short` is the rail chip, `stamp` the receipt seal. */
const STATUS = {
  running: { cls: "run", zh: "跑着", en: "running", stampZh: "● 跑着 · PRINTING", stampEn: "● RUNNING · PRINTING" },
  "needs-input": { cls: "wait", zh: "等你", en: "waiting", stampZh: "▲ 等你 · ATTN", stampEn: "▲ WAITING · ATTN" },
  attention: { cls: "err", zh: "停下", en: "stopped", stampZh: "✕ 停下 · STOPPED", stampEn: "✕ STOPPED" },
  unseen: { cls: "merged", zh: "完成", en: "done", stampZh: "✓ 完成 · DONE", stampEn: "✓ DONE" },
  busy: { cls: "idle", zh: "忙", en: "busy", stampZh: "◌ 忙 · BUSY", stampEn: "◌ BUSY" },
  idle: { cls: "idle", zh: "空闲", en: "idle", stampZh: "○ 空闲 · IDLE", stampEn: "○ IDLE" },
} as const

export function status(kind: string, locale: string) {
  const s = STATUS[kind as keyof typeof STATUS] ?? STATUS.idle
  const zh = locale !== "en"
  return { cls: s.cls, label: zh ? s.zh : s.en, stamp: zh ? s.stampZh : s.stampEn }
}

/** The status groups the top bar filters on, in the mockup's order, with the dot each one wears. */
export const GROUPS = [
  { id: "working", dot: "run" },
  { id: "waiting-on-you", dot: "wait" },
  { id: "attention", dot: "err" },
  { id: "merged", dot: "merged" },
] as const

/** Engine glyphs by the built-in engine a session runs; any other gets a plain dot in its colour. */
export function EngineGlyph({ family, color }: { family?: string; color?: string }) {
  const style = { color: color ?? "var(--muted)" }
  const svg =
    family === "claude" ? (
      <path d="M8 2.2v11.6M2.8 5.2l10.4 5.6M13.2 5.2L2.8 10.8" />
    ) : family === "codex" ? (
      <path d="M5.5 4.5L2.5 8l3 3.5M10.5 4.5L13.5 8l-3 3.5M9 3.5L7 12.5" strokeLinejoin="round" />
    ) : family === "gemini" ? (
      <path
        d="M8 1.5C8.6 5.4 10.6 7.4 14.5 8c-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5C5.4 7.4 7.4 5.4 8 1.5z"
        fill="currentColor"
        stroke="none"
      />
    ) : (
      <circle cx="8" cy="8" r="3.2" fill="currentColor" stroke="none" />
    )
  return (
    <span className="rc-eng" style={style} aria-hidden="true">
      {/* biome-ignore lint/a11y/noSvgWithoutTitle: decorative, its wrapper is aria-hidden and the row names the engine in text */}
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        {svg}
      </svg>
    </span>
  )
}

/** A value the package's slots share across the page; each slot is its own React tree. */
function shared<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  const set = (next: T) => {
    if (next === value) return
    value = next
    for (const fn of listeners) fn()
  }
  const use = () =>
    useSyncExternalStore(
      (fn) => {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
      () => value,
    )
  return [set, use] as const
}

/** Which centre view is up, shared by the header (the switch) and `session.body` (what it shows). */
export const [setCentreView, useCentreView] = shared<"log" | "terminal">("log")

/** The name of this package's own phone tab: the thermal feed. */
export const FEED_VIEW = "receipt"

export const pad2 = (n: number) => String(n).padStart(2, "0")
export function clock(at: number) {
  if (!at) return "--:--:--"
  const d = new Date(at)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}
export const fmtK = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}K` : String(n))
export function elapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 3600) return `${pad2(Math.floor(s / 60))}m ${pad2(s % 60)}s`
  if (s < 86400) return `${Math.floor(s / 3600)}h ${pad2(Math.floor((s % 3600) / 60))}m`
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`
}
export const basename = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p

interface Tool {
  readonly name: string
  readonly summary: string
  readonly failed: boolean
  readonly input?: unknown
  /** When its result came in; with the call's start, its duration. */
  readonly endedAt?: number
  readonly at?: number
}

/** A call's run time as the mockup prints it: `24ms`, `1.4s`, `2m 05s`; "" while unknown. */
export function took(tool: { readonly at?: number; readonly endedAt?: number }) {
  if (!tool.at || !tool.endedAt || tool.endedAt < tool.at) return ""
  const ms = tool.endedAt - tool.at
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`
  return `${Math.floor(ms / 60_000)}m ${pad2(Math.floor((ms % 60_000) / 1000))}s`
}

const lines = (s: unknown) => (typeof s === "string" && s.length > 0 ? s.split("\n").length : 0)

/** Lines an edit call adds and removes, read from what the engine wrote; null for a call that edits nothing. */
export function editStats(tool: Tool): { add: number; rem: number } | null {
  const input = (tool.input ?? {}) as Record<string, unknown>
  if (typeof input.new_string === "string" || typeof input.old_string === "string")
    return { add: lines(input.new_string), rem: lines(input.old_string) }
  if (Array.isArray(input.edits)) {
    let add = 0
    let rem = 0
    for (const e of input.edits as Record<string, unknown>[]) {
      add += lines(e?.new_string)
      rem += lines(e?.old_string)
    }
    return { add, rem }
  }
  if (typeof input.content === "string" && /write/i.test(tool.name)) return { add: lines(input.content), rem: 0 }
  const patch = typeof input.patch === "string" ? input.patch : typeof input.input === "string" ? input.input : ""
  if (patch && /patch/i.test(tool.name)) {
    let add = 0
    let rem = 0
    for (const l of patch.split("\n")) {
      if (l.startsWith("+") && !l.startsWith("+++")) add++
      else if (l.startsWith("-") && !l.startsWith("---")) rem++
    }
    return { add, rem }
  }
  return null
}

const looksPath = (s: string) => /^[~./\w-]*\/[\w./@-]+$/.test(s) || /^[\w-]+\.\w{1,6}$/.test(s)

/** A tool call as one receipt line: a verb stamp, what it touched, and the value at the end of the leader. */
/** `cd <worktree> && …` says where, not what. */
export const dropCd = (s: string) => s.replace(/^cd\s+\S+\s*&&\s*/, "")

/** A tool name without an MCP server prefix: `mcp__x__Bash` reads as `Bash`. */
export const toolName = (name: string) => name.replace(/^mcp__.+?__/, "")

export function receiptLine(tool: Tool) {
  const name = toolName(tool.name)
  const edit = editStats(tool)
  const shell = /^(bash|shell|exec|local_shell|run)/i.test(name)
  const test =
    shell && /\b(vitest|jest|pytest|bun (run )?test|npm (run )?test|go test|cargo test|pre-pr)\b/.test(tool.summary)
  const verb = tool.failed
    ? "ERR"
    : edit
      ? /write/i.test(name)
        ? "WRITE"
        : "EDIT"
      : test
        ? "TEST"
        : shell
          ? "BASH"
          : name.slice(0, 6).toUpperCase()
  const cls = tool.failed
    ? "ERR"
    : edit
      ? "EDIT"
      : test
        ? "TEST"
        : shell
          ? "BASH"
          : /^(read|grep|glob|ls|webfetch|websearch|view)/i.test(name)
            ? "READ"
            : /^(task|agent)/i.test(name)
              ? "PR"
              : "BASH"
  // `cd <worktree> && …` says where, not what: the receipt prints the what.
  // A summary may start with "…/" where Rove shortened a long path; the receipt prints its file name.
  const what = dropCd(tool.summary).replace(/^…(?=\/)/, "")
  const desc = looksPath(what) ? basename(what) : what || name
  const val = tool.failed ? "FAIL" : edit ? `+${edit.add}/-${edit.rem}` : took(tool) || "OK"
  return { verb, cls, desc, val, tone: tool.failed ? "neg" : edit ? "pos" : "" }
}

/** A barcode drawn from the session id: the same id always prints the same bars. */
export function Barcode({ seed, height = 34 }: { seed: string; height?: number }) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  const total = 240
  const bars: [number, number, number][] = [
    [2, 2, height],
    [6, 1, height],
  ]
  let x = 10
  while (x < total - 10) {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    const w = (Math.abs(h) % 3) + 1
    const gap = (Math.abs(h >>> 4) % 3) + 1.5
    bars.push([x, w, Math.abs(h >>> 9) % 7 === 0 ? height : height - 4])
    x += w + gap
  }
  bars.push([total - 7, 1, height], [total - 4, 2, height])
  return (
    <svg className="rc-barcode" viewBox={`0 0 ${total} ${height}`} fill="currentColor" aria-hidden="true">
      {bars.map(([bx, w, bh]) => (
        <rect key={bx} x={bx.toFixed(1)} y="0" width={w} height={bh} />
      ))}
    </svg>
  )
}
