import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { unquoteGitPath } from "@sma1lboy/rove-core/lib/pure/git-parsers.ts"
import { runWorktreeGit } from "@sma1lboy/rove-core/worktree/content.ts"
import { largeFiles, leaveOut } from "@sma1lboy/rove-core/worktree/large-files.ts"
import type { Row } from "./rows"

export const TEXT_SEARCH_TIMEOUT_MS = 5_000
export const TEXT_SEARCH_LIMIT = 500

export function matchFileNames(files: readonly string[], query: string): string[] {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0) return []
  const inName: string[] = []
  const inDir: string[] = []
  for (const path of files) {
    const lower = path.toLowerCase()
    if (!lower.includes(needle)) continue
    const base = lower.slice(lower.lastIndexOf("/") + 1)
    if (base.includes(needle)) inName.push(path)
    else inDir.push(path)
  }
  return [...inName, ...inDir]
}

export async function grepFileText(worktreePath: string, query: string, signal?: AbortSignal): Promise<string[]> {
  const needle = query.trim()
  if (needle.length === 0) return []
  const large = await largeFiles(execHostForWorktreePath(worktreePath), worktreePath, worktreePath, signal)
  const result = await runWorktreeGit(
    worktreePath,
    [
      "-c",
      "core.quotePath=false",
      "grep",
      "-l",
      "-I",
      "-i",
      "-F",
      "--untracked",
      "-e",
      needle,
      "--",
      ".",
      ...leaveOut(large),
    ],
    { signal, timeoutMs: TEXT_SEARCH_TIMEOUT_MS },
  )
  if (result.status === 1) return []
  if (result.status !== 0) throw new Error((result.stderr ?? "").trim() || "git grep failed")
  const out: string[] = []
  for (const line of (result.stdout ?? "").split("\n")) {
    const path = unquoteGitPath(line.replace(/\r$/, ""))
    if (path.length === 0) continue
    out.push(path)
    if (out.length >= TEXT_SEARCH_LIMIT) break
  }
  return out
}

export function searchRows(nameMatches: readonly string[], textMatches: readonly string[]): Row[] {
  const rows: Row[] = nameMatches.map((path) => ({ kind: "file", path, name: path, depth: 0 }))
  const seen = new Set(nameMatches)
  for (const path of textMatches) {
    if (seen.has(path)) continue
    seen.add(path)
    rows.push({ kind: "file", path, name: path, depth: 0, textMatch: true })
  }
  return rows
}
