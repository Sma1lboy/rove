import { useEffect, useRef, useState } from "react"
import { requireChunk } from "../lib/chunk-load.ts"
import type { DiffRow } from "./diff.ts"

export type SyntaxKind = "comment" | "string" | "keyword" | "number" | "function" | "type" | "operator"

export interface Span {
  readonly from: number
  readonly to: number
  readonly kind: SyntaxKind
}

const BY_EXT: Readonly<Record<string, string>> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  json: "json",
  jsonc: "json",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  py: "python",
  go: "go",
  rs: "rust",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  md: "markdown",
  mdx: "markdown",
  c: "c",
  h: "c",
  cc: "cpp",
  cpp: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  rb: "ruby",
  sql: "sql",
  css: "css",
  scss: "scss",
  html: "markup",
  htm: "markup",
  xml: "markup",
  svg: "markup",
  vue: "markup",
  graphql: "graphql",
  gql: "graphql",
  svelte: "markup",
  zig: "zig",
  zon: "zig",
  ex: "elixir",
  exs: "elixir",
  mk: "makefile",
}

export function languageOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1)
  if (/^dockerfile/i.test(name)) return "docker"
  if (/^(?:gnu)?makefile$/i.test(name)) return "makefile"
  const dot = name.lastIndexOf(".")
  return dot > 0 ? (BY_EXT[name.slice(dot + 1).toLowerCase()] ?? null) : null
}

export interface SyntaxJob {
  readonly lang: string
  readonly lines: string[]
  readonly rows: number[]
}

const MAX_LINE = 2000
const CHUNK = 500

export function syntaxJobs(rows: readonly DiffRow[]): SyntaxJob[] {
  const jobs: SyntaxJob[] = []
  let side: { now: SyntaxJob | null; was: SyntaxJob | null } = { now: null, was: null }
  let path: string | null = null
  const push = (job: SyntaxJob | null, row: DiffRow, i: number | null) => {
    if (!job) return
    if (job.lines.length === CHUNK) {
      const next = { lang: job.lang, lines: [], rows: [] }
      jobs.push(next)
      if (job === side.now) side.now = next
      else side.was = next
      return push(next, row, i)
    }
    job.lines.push(row.text.length > MAX_LINE ? "" : row.text)
    job.rows.push(i ?? -1)
  }
  rows.forEach((row, i) => {
    if (row.path !== path) {
      path = row.path
      const lang = path ? languageOf(path) : null
      side = lang
        ? { now: { lang, lines: [], rows: [] }, was: { lang, lines: [], rows: [] } }
        : { now: null, was: null }
      if (side.now && side.was) jobs.push(side.now, side.was)
    }
    if (row.kind === "add") push(side.now, row, i)
    else if (row.kind === "del") push(side.was, row, i)
    else if (row.kind === "ctx") {
      push(side.now, row, i)
      push(side.was, row, null)
    }
  })
  return jobs.filter((job) => job.rows.some((r) => r >= 0))
}

const pause = () => new Promise((done) => setTimeout(done, 0))
const RELEASED_MS = 50

function mouseHeld() {
  let held = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const off = new AbortController()
  const at = { capture: true, signal: off.signal }
  const up = () => {
    timer = setTimeout(() => {
      held = false
    }, RELEASED_MS)
  }
  const down = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || e.ctrlKey) return
    clearTimeout(timer)
    held = true
  }
  window.addEventListener("pointerdown", down, at)
  window.addEventListener("pointerup", up, at)
  window.addEventListener("pointercancel", up, at)
  return {
    held: () => held,
    released: async () => {
      while (held) await new Promise((done) => setTimeout(done, RELEASED_MS))
    },
    stop: () => {
      held = false
      off.abort()
    },
  }
}

const syntaxCache = new WeakMap<readonly DiffRow[], ReadonlyMap<number, readonly Span[]>>()

export function useSyntax(rows: readonly DiffRow[]): ReadonlyMap<number, readonly Span[]> {
  const cached = syntaxCache.get(rows)
  const [done, setDone] = useState<{ rows: readonly DiffRow[]; spans: ReadonlyMap<number, readonly Span[]> }>()
  const pressed = useRef<ReturnType<typeof mouseHeld> | null>(null)
  useEffect(() => {
    if (syntaxCache.has(rows)) return
    const jobs = syntaxJobs(rows)
    if (jobs.length === 0) return
    let live = true
    const mouse = mouseHeld()
    pressed.current = mouse
    const spans = new Map<number, readonly Span[]>()
    void requireChunk(import("./diff-syntax-prism.ts")).then(async ({ highlightLines }) => {
      let since = performance.now()
      for (const job of jobs) {
        if (!live) return
        const lines = highlightLines(job.lang, job.lines)
        job.rows.forEach((row, n) => {
          const line = lines[n]
          if (row >= 0 && line) spans.set(row, line)
        })
        if (performance.now() - since > 48) {
          await mouse.released()
          if (!live) return
          setDone({ rows, spans: new Map(spans) })
          await pause()
          since = performance.now()
        }
      }
      await mouse.released()
      if (live) {
        syntaxCache.set(rows, spans)
        setDone({ rows, spans })
      }
    })
    return () => {
      live = false
      mouse.stop()
    }
  }, [rows])
  const ready = cached ?? (done?.rows === rows ? done.spans : EMPTY)
  const [tries, setTries] = useState(0)
  const drawn = useRef({ rows, spans: ready })
  const waits = drawn.current.rows === rows && drawn.current.spans !== ready && pressed.current?.held() === true
  if (!waits) drawn.current = { rows, spans: ready }
  // biome-ignore lint/correctness/useExhaustiveDependencies: a mouse pressed again before the redraw waits again
  useEffect(() => {
    if (!waits) return
    let live = true
    void pressed.current?.released().then(() => live && setTries((n) => n + 1))
    return () => {
      live = false
    }
  }, [waits, tries])
  return drawn.current.spans
}

const EMPTY: ReadonlyMap<number, readonly Span[]> = new Map()
