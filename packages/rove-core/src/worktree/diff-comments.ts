import { randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { execHostForWorktreePath } from "../exec/resolve.ts"
import { isRemoteWorkspace } from "../machines/remote-workspace.ts"

export type DiffComment = {
  readonly id: string
  readonly filePath: string
  readonly startLine?: number
  readonly line: number
  readonly body: string
  readonly code?: string
  readonly createdAt: number
  readonly sentAt?: number
}

function fenceFor(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
  return "`".repeat(Math.max(3, longest + 1))
}

export function formatDiffComment(
  c: Pick<DiffComment, "filePath" | "startLine" | "line" | "body" | "code">,
  stale = false,
): string {
  const escaped = c.body.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n")
  const location =
    c.startLine !== undefined && c.startLine !== c.line ? `Lines: ${c.startLine}-${c.line}` : `Line: ${c.line}`
  const staleNote = stale
    ? ["Note: this path is no longer in the branch — it was renamed or deleted after the note was written."]
    : []
  const fence = c.code ? fenceFor(c.code) : ""
  const quoted = c.code ? ["Code:", `${fence}diff`, c.code, fence] : []
  return [`File: ${c.filePath}`, location, ...staleNote, ...quoted, `User comment: "${escaped}"`].join("\n")
}

export function formatDiffComments(
  comments: readonly Pick<DiffComment, "filePath" | "startLine" | "line" | "body" | "code">[],
  worktreePath?: string,
): string {
  const root =
    worktreePath && !isRemoteWorkspace(worktreePath) && !execHostForWorktreePath(worktreePath).isRemote
      ? worktreePath
      : undefined
  return comments
    .map((c) => formatDiffComment(c, root !== undefined && !existsSync(resolve(root, c.filePath))))
    .join("\n\n")
}

export function unsentComments(comments: readonly DiffComment[]): readonly DiffComment[] {
  return comments.filter((c) => c.sentAt === undefined)
}

export type DiffRow = {
  readonly kind: "add" | "del" | "ctx"
  readonly line: number
  readonly text: string
}

const QUOTE_ROWS = 40
const QUOTE_WIDTH = 160
const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

export function unifiedDiffRows(diff: string): readonly DiffRow[] {
  const rows: DiffRow[] = []
  let oldLine = 0
  let newLine = 0
  let inHunk = false
  for (const line of diff.split("\n")) {
    const m = HUNK_HEADER.exec(line)
    if (m) {
      oldLine = Number(m[1])
      newLine = Number(m[2])
      inHunk = true
      continue
    }
    if (!inHunk) continue
    const c = line[0]
    if (c === "+") rows.push({ kind: "add", line: newLine++, text: line })
    else if (c === "-") rows.push({ kind: "del", line: oldLine++, text: line })
    else if (c === " ") {
      rows.push({ kind: "ctx", line: newLine, text: line })
      oldLine++
      newLine++
    } else if (c !== "\\") inHunk = false
  }
  return rows
}

export function commentRange(
  rows: readonly DiffRow[],
  cursor: number,
  anchor: number | null,
): { line: number; startLine?: number; code: string } | null {
  const cursorRow = rows[cursor]
  if (!cursorRow) return null
  const only = { line: cursorRow.line, code: quote([cursorRow]) }
  if (anchor == null || anchor === cursor) return only
  const picked = rows.slice(Math.min(anchor, cursor), Math.max(anchor, cursor) + 1)
  const first = picked[0]
  const last = picked[picked.length - 1]
  if (!first || !last || first.line >= last.line) return only
  return { line: last.line, startLine: first.line, code: quote(picked) }
}

function quote(rows: readonly DiffRow[]): string {
  return rows
    .slice(0, QUOTE_ROWS)
    .map((row) => row.text.slice(0, QUOTE_WIDTH + 1))
    .join("\n")
}

function covers(c: DiffComment, row: DiffRow): boolean {
  if (row.line < (c.startLine ?? c.line) || row.line > c.line) return false
  const quoted = c.code?.split("\n") ?? []
  return quoted.length === 0 || quoted.some((line) => line.startsWith("-") === (row.kind === "del"))
}

export type ReviewPaintKind = "cursor" | "range" | "note"

export function computeReviewPaint(
  rows: readonly DiffRow[],
  cursor: number,
  anchor: number | null,
  comments: readonly DiffComment[],
  filePath: string,
): ReadonlyMap<number, ReviewPaintKind> {
  const paint = new Map<number, ReviewPaintKind>()
  const unsent = unsentComments(comments).filter((c) => c.filePath === filePath)
  if (unsent.length > 0) {
    rows.forEach((row, i) => {
      if (unsent.some((c) => covers(c, row))) paint.set(i, "note")
    })
  }
  if (anchor != null) {
    const lo = Math.min(anchor, cursor)
    const hi = Math.max(anchor, cursor)
    for (let i = lo; i <= hi; i++) paint.set(i, "range")
  }
  paint.set(cursor, "cursor")
  return paint
}

export function commentAtRow(
  rows: readonly DiffRow[],
  cursor: number,
  comments: readonly DiffComment[],
  filePath: string,
): DiffComment | undefined {
  const row = rows[cursor]
  if (!row) return undefined
  for (let i = comments.length - 1; i >= 0; i -= 1) {
    const c = comments[i]
    if (c && c.filePath === filePath && covers(c, row)) return c
  }
  return undefined
}

export function diffCommentsKey(taskId: string): string {
  return `diffComments.${taskId}`
}

type NewDiffComment = Pick<DiffComment, "filePath" | "startLine" | "line" | "body" | "code">

export interface DiffReviewApi {
  readonly comments: readonly DiffComment[]
  add(input: NewDiffComment): void
  remove(id: string): void
  send(worktreePath?: string): boolean
}

export type DiffCommentsKv = {
  get(key: string, defaultValue?: unknown): unknown
  update(key: string, mutate: (current: unknown) => unknown): boolean
}

export function buildDiffReview(
  kv: DiffCommentsKv,
  taskId: string,
  sendToEngine: (text: string) => boolean,
): DiffReviewApi {
  const key = diffCommentsKey(taskId)
  const read = (): readonly DiffComment[] => (kv.get(key, []) as DiffComment[] | null) ?? []
  const change = (mutate: (notes: readonly DiffComment[]) => readonly DiffComment[]): void => {
    kv.update(key, (current) => mutate(Array.isArray(current) ? (current as DiffComment[]) : []))
  }
  return {
    comments: read(),
    add(input) {
      const note: DiffComment = { ...input, id: randomUUID(), createdAt: Date.now() }
      change((notes) => [...notes, note])
    },
    remove(id) {
      change((notes) => notes.filter((c) => c.id !== id))
    },
    send(worktreePath) {
      const unsent = unsentComments(read())
      if (unsent.length === 0) return true
      if (!sendToEngine(formatDiffComments(unsent, worktreePath))) return false
      const batch = new Set(unsent.map((c) => c.id))
      const sentAt = Date.now()
      change((notes) => notes.map((c) => (batch.has(c.id) && c.sentAt === undefined ? { ...c, sentAt } : c)))
      return true
    },
  }
}
