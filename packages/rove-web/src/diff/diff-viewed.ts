import type { DiffRow } from "./diff.ts"

const KEY = "rove.diffViewed"

export type ViewedMarks = Readonly<Record<string, string>>

const markKey = (taskId: string, path: string): string => `${taskId}\0${path}`

const LONG_LINE = 4096

function hashRows(rows: readonly DiffRow[]): string {
  let h = 0x811c9dc5
  for (const row of rows) {
    const text =
      row.text.length > LONG_LINE
        ? `${row.text.slice(0, LONG_LINE / 2)}${row.text.length}${row.text.slice(-LONG_LINE / 2)}`
        : row.text
    const s = `${row.kind}${text}\n`
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  }
  return (h >>> 0).toString(16)
}

export function fileHashes(rows: readonly DiffRow[]): Map<string, string> {
  const out = new Map<string, string>()
  let from = -1
  const close = (to: number) => {
    const path = from >= 0 ? rows[from]?.path : null
    if (path) out.set(path, hashRows(rows.slice(from + 1, to)))
  }
  rows.forEach((row, i) => {
    if (row.kind !== "file") return
    close(i)
    from = i
  })
  close(rows.length)
  return out
}

export function readStoredMap(key: string): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "{}")
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {}
    return Object.fromEntries(Object.entries(saved).filter((e): e is [string, string] => typeof e[1] === "string"))
  } catch {
    return {}
  }
}

export function loadMarks(): ViewedMarks {
  return readStoredMap(KEY)
}

export function saveMarks(marks: ViewedMarks): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(marks))
  } catch {}
}

export function viewedFiles(marks: ViewedMarks, taskId: string, hashes: ReadonlyMap<string, string>): Set<string> {
  const out = new Set<string>()
  for (const [path, hash] of hashes) if (marks[markKey(taskId, path)]?.split("@")[0] === hash) out.add(path)
  return out
}

export function changedSinceViewed(
  marks: ViewedMarks,
  taskId: string,
  hashes: ReadonlyMap<string, string>,
  seenIn: string | null,
): Set<string> {
  const out = new Set<string>()
  if (seenIn === null) return out
  for (const [path, hash] of hashes) {
    const mark = marks[markKey(taskId, path)]
    if (mark?.endsWith(`@${seenIn}`) && !mark.startsWith(`${hash}@`)) out.add(path)
  }
  return out
}

export function withMark(
  marks: ViewedMarks,
  taskId: string,
  path: string,
  hash: string | undefined,
  seenIn: string | null = null,
): ViewedMarks {
  const next = { ...marks }
  if (hash === undefined) delete next[markKey(taskId, path)]
  else next[markKey(taskId, path)] = seenIn === null ? hash : `${hash}@${seenIn}`
  return next
}

export function nextAfter(sorted: readonly number[], from: number): number | null {
  return sorted.find((n) => n > from) ?? sorted[0] ?? null
}

const WS_KEY = "rove.diffIgnoreWs"

export function loadIgnoreWs(): boolean {
  try {
    return localStorage.getItem(WS_KEY) === "1"
  } catch {
    return false
  }
}

export function saveIgnoreWs(on: boolean): void {
  try {
    localStorage.setItem(WS_KEY, on ? "1" : "0")
  } catch {}
}
