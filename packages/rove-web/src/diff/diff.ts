import { type StubNote, patchPath, readStub } from "@sma1lboy/rove-core/lib/pure/diff-patch.ts"
import type { CSSProperties } from "react"
import type { DiffGap } from "./diff-tidy.ts"
import { patchNoteText } from "./patch-note.ts"

export type DiffRowKind = "file" | "hunk" | "add" | "del" | "ctx" | "meta"

export interface DiffRow {
  readonly kind: DiffRowKind
  readonly text: string
  readonly oldNo: number | null
  readonly newNo: number | null
  readonly path: string | null
  readonly foreignOld?: true
  readonly stub?: StubNote
  readonly change?: "added" | "deleted"
  readonly gap?: DiffGap
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

export function parseUnifiedDiff(text: string, fallbackPath: string | null = null, foreignBase = false): DiffRow[] {
  const rows: DiffRow[] = []
  let oldNo = 0
  let newNo = 0
  let path = fallbackPath
  let inHunk = false
  let head = -1
  for (const line of text.replace(/\n$/, "").split("\n")) {
    if (line.startsWith("diff --git ")) {
      path = patchPath(line, path)
      inHunk = false
      head = rows.length
      rows.push({ kind: "file", text: path ?? line, oldNo: null, newNo: null, path })
      continue
    }
    const hunk = HUNK.exec(line)
    if (hunk) {
      oldNo = Number(hunk[1])
      newNo = Number(hunk[2])
      inHunk = true
      rows.push({ kind: "hunk", text: line, oldNo: null, newNo: null, path })
      continue
    }
    if (!inHunk) {
      const named = patchPath(line, path)
      if (named !== path && head >= 0) {
        path = named
        for (let i = head; i < rows.length; i++) rows[i] = { ...(rows[i] as DiffRow), path }
        rows[head] = { ...(rows[head] as DiffRow), text: path ?? line }
      }
      const stub = readStub(line)
      if (stub) {
        rows.push({ kind: "meta", text: patchNoteText(stub), oldNo: null, newNo: null, path, stub })
        continue
      }
      rows.push({ kind: "meta", text: line, oldNo: null, newNo: null, path })
      continue
    }
    if (line.startsWith("+")) rows.push({ kind: "add", text: line.slice(1), oldNo: null, newNo: newNo++, path })
    else if (line.startsWith("-")) {
      rows.push({
        kind: "del",
        text: line.slice(1),
        oldNo: oldNo++,
        newNo: null,
        path,
        ...(foreignBase ? { foreignOld: true as const } : {}),
      })
    } else if (line.startsWith("\\")) rows.push({ kind: "meta", text: line, oldNo: null, newNo: null, path })
    else rows.push({ kind: "ctx", text: line.slice(1), oldNo: oldNo++, newNo: newNo++, path })
  }
  return rows
}

export function codeRows(text: string, path: string): DiffRow[] {
  return text
    .replace(/\n$/, "")
    .split("\n")
    .map((line, i) => ({ kind: "ctx", text: line, oldNo: null, newNo: i + 1, path }))
}

export function lineNoRoom(rows: readonly DiffRow[]): CSSProperties {
  let most = 0
  for (const { oldNo, newNo } of rows) most = Math.max(most, oldNo ?? 0, newNo ?? 0)
  return { "--line-no": `${String(most).length}ch` } as CSSProperties
}

export function displayLine(row: DiffRow): number | null {
  return row.kind === "del"
    ? row.foreignOld
      ? null
      : row.oldNo
    : row.kind === "add" || row.kind === "ctx"
      ? row.newNo
      : null
}

export function chatReference(range: { path: string; line: number; startLine?: number }): string {
  const lines = range.startLine ? `lines ${range.startLine}-${range.line}` : `line ${range.line}`
  return `@${range.path} (${lines}) `
}

export function noteRange(
  rows: readonly DiffRow[],
  cursor: number,
  anchor: number | null,
): { path: string; line: number; startLine?: number } | null {
  const at = rows[cursor]
  const line = at ? displayLine(at) : null
  if (!at?.path || line === null) return null
  if (anchor === null || anchor === cursor) return { path: at.path, line }
  const from = rows[Math.min(anchor, cursor)]
  const to = rows[Math.max(anchor, cursor)]
  const start = from ? displayLine(from) : null
  const end = to ? displayLine(to) : null
  if (start === null || end === null || from?.path !== to?.path) return { path: at.path, line }
  return start === end
    ? { path: at.path, line: end }
    : { path: at.path, startLine: Math.min(start, end), line: Math.max(start, end) }
}

export interface NoteTarget {
  readonly path: string
  readonly line: number
  readonly startLine?: number
  readonly first: number
  readonly last: number
}

export function noteTarget(rows: readonly DiffRow[], cursor: number, anchor: number | null): NoteTarget | null {
  const range = noteRange(rows, cursor, anchor)
  if (!range) return null
  const spans = range.startLine !== undefined && anchor !== null
  return { ...range, first: spans ? Math.min(anchor, cursor) : cursor, last: spans ? Math.max(anchor, cursor) : cursor }
}

export function visibleIndexes(rows: readonly DiffRow[], folded: ReadonlySet<string>): number[] {
  const shown: number[] = []
  let hiding = false
  rows.forEach((row, i) => {
    if (row.kind === "file") hiding = row.path !== null && folded.has(row.path)
    if (!hiding || row.kind === "file") shown.push(i)
  })
  return shown
}

export function fileStats(rows: readonly DiffRow[]): Map<number, { added: number; removed: number }> {
  const stats = new Map<number, { added: number; removed: number }>()
  let at = -1
  rows.forEach((row, i) => {
    if (row.kind === "file") {
      at = i
      stats.set(i, { added: 0, removed: 0 })
      return
    }
    const stat = stats.get(at)
    if (!stat) return
    if (row.stub?.kind === "large") {
      stat.added += row.stub.added
      stat.removed += row.stub.deleted
    } else if (row.kind === "add") stat.added++
    else if (row.kind === "del") stat.removed++
  })
  return stats
}
