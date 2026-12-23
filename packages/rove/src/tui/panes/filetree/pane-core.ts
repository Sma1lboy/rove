import { watch } from "node:fs"
import type { FileStatus } from "@sma1lboy/rove-core/worktree/git-status.ts"
import type { Row } from "./rows"

export function statusToken(s: FileStatus): "warning" | "added" | "removed" | "textMuted" | "info" {
  switch (s) {
    case "M":
      return "warning"
    case "A":
      return "added"
    case "D":
      return "removed"
    case "?":
      return "textMuted"
    case "R":
    case "C":
    case "U":
    case "T":
      return "info"
  }
}

export function summarizeGitError(raw: string, t: (key: string) => string): string {
  const kind = classifyGitError(raw)
  if (kind) return t(`files.error.${kind}`)
  const colon = raw.indexOf(": ")
  if (colon >= 0 && raw.startsWith("git ")) return raw.slice(colon + 2).trim() || t("files.error.gitFailed")
  return raw.trim() || t("files.error.gitFailed")
}

type GitErrorKind = "notGitRepo" | "pathMissing" | "permissionDenied" | "gitNotInstalled"

function classifyGitError(raw: string): GitErrorKind | null {
  const m = raw.toLowerCase()
  if (m.includes("not a git repository")) return "notGitRepo"
  if (m.includes("does not exist") || m.includes("enoent")) return "pathMissing"
  if (m.includes("permission denied") || m.includes("eacces")) return "permissionDenied"
  if (m.includes("git: not found") || m.includes("command not found")) return "gitNotInstalled"
  return null
}

export function gitErrorIsRetryable(raw: string): boolean {
  const kind = classifyGitError(raw)
  return kind !== "notGitRepo" && kind !== "gitNotInstalled"
}

export type StatWidths = { added: number; deleted: number }

export function computeStatWidths(rows: readonly Row[]): StatWidths {
  let added = 0
  let deleted = 0
  for (const row of rows) {
    if (row.kind !== "status") continue
    if (row.added != null) added = Math.max(added, String(row.added).length + 1)
    if (row.deleted != null) deleted = Math.max(deleted, String(row.deleted).length + 1)
  }
  return { added, deleted }
}

const MIN_PATH_CELLS = 16

export function fitStatColumns(paneWidth: number, w: StatWidths): { stats: StatWidths; path: number } {
  const room = Math.max(1, paneWidth - 6)
  const path = room - (w.added > 0 ? w.added + 1 : 0) - (w.deleted > 0 ? w.deleted + 1 : 0)
  return path < MIN_PATH_CELLS ? { stats: { added: 0, deleted: 0 }, path: room } : { stats: w, path }
}

export function statCell(value: number | null | undefined, width: number, sign: "+" | "-"): string {
  const glyph = sign === "-" ? "−" : sign
  return value == null ? " ".repeat(width) : `${glyph}${value}`.padStart(width)
}

export function toggleDir(expanded: ReadonlySet<string>, path: string): ReadonlySet<string> {
  const next = new Set(expanded)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  return next
}

export type NavAction = { type: "expand" | "collapse"; path: string } | { type: "cursor"; index: number }

export function expandOrDescendAction(rows: readonly Row[], cursorIndex: number): NavAction | null {
  const row = rows[cursorIndex]
  if (!row) return null
  if (row.kind === "status") {
    if (row.fileCount == null) return null
    if (!row.expanded) return { type: "expand", path: row.path }
    return cursorIndex + 1 < rows.length ? { type: "cursor", index: cursorIndex + 1 } : null
  }
  if (row.kind !== "dir") return null
  if (!row.expanded && row.hasChildren) return { type: "expand", path: row.path }
  if (row.expanded && cursorIndex + 1 < rows.length) return { type: "cursor", index: cursorIndex + 1 }
  return null
}

export function collapseOrParentAction(rows: readonly Row[], cursorIndex: number): NavAction | null {
  const row = rows[cursorIndex]
  if (!row) return null
  if (row.kind === "dir" && row.expanded) return { type: "collapse", path: row.path }
  if (row.kind === "status" && row.fileCount != null && row.expanded) return { type: "collapse", path: row.path }
  if (row.depth == null) return null
  const targetDepth = row.depth - 1
  if (targetDepth < 0) return null
  for (let j = cursorIndex - 1; j >= 0; j--) {
    const candidate = rows[j]
    if (candidate?.depth !== targetDepth) continue
    if (candidate.kind === "dir" || (candidate.kind === "status" && candidate.fileCount != null)) {
      return { type: "cursor", index: j }
    }
  }
  return null
}

export function followScrollTop(scrollTop: number, viewportHeight: number, cursorIndex: number): number | null {
  if (viewportHeight <= 0) return null
  if (cursorIndex < scrollTop) return cursorIndex
  if (cursorIndex >= scrollTop + viewportHeight) return cursorIndex - viewportHeight + 1
  return null
}

export function watchEventRelevant(filename: string): boolean {
  if (filename === ".git" || filename.startsWith(".git/") || filename.startsWith(".git\\")) return false
  if (filename.startsWith("node_modules/") || filename.startsWith("node_modules\\")) return false
  return true
}

type EventedWatcher = ReturnType<typeof watch> & { on(event: "error", listener: (err: Error) => void): void }

export function watchWorktree(path: string, onChange: () => void, debounceMs = 500): () => void {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let watcher: EventedWatcher | null = null
  try {
    watcher = watch(path, { recursive: true }, (_event, filename) => {
      if (filename == null) return
      if (!watchEventRelevant(filename.toString())) return
      if (debounceTimer != null) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        onChange()
      }, debounceMs)
    }) as EventedWatcher
    watcher.on("error", () => {})
  } catch {}
  return () => {
    if (debounceTimer != null) clearTimeout(debounceTimer)
    if (watcher != null) watcher.close()
  }
}
