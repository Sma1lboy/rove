import { lstat, readdir, realpath } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { parseJsonLine } from "../../history/file-bounds.ts"
import { historyWorktree } from "../../history/history-worktree.ts"
import { transcriptPrefix } from "../../history/task-transcript.ts"

async function sessionHeader(file: string) {
  const prefix = await transcriptPrefix(file, 16 * 1024).catch(() => "")
  const [first, second] = prefix.split("\n", 2)
  const row = parseJsonLine(first ?? "")
  const header = row?.type === "title" ? parseJsonLine(second ?? "") : row
  return header?.type === "session" ? header : null
}

async function containsSubagent(parent: string, id: string): Promise<boolean> {
  const dir = parent.slice(0, -".jsonl".length)
  if (!(await lstat(dir).catch(() => null))?.isDirectory()) return false
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const folders = new Set(entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name))
  const resolved = await realpath(parent).catch(() => null)
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue
    const file = join(dir, entry.name)
    const header = await sessionHeader(file)
    if (typeof header?.parentSession !== "string") continue
    if (!samePath(header.parentSession, parent) && !samePath(header.parentSession, resolved)) continue
    if (header.forkTrigger !== undefined && header.forkTrigger !== "task") continue
    if (header.id === id) return true
    if (folders.has(entry.name.slice(0, -".jsonl".length)) && (await containsSubagent(file, id))) return true
  }
  return false
}

export async function ompSubagentRootId(
  id: string,
  worktree: string,
  files: readonly { readonly path: string; readonly sessionId: string }[],
): Promise<string | null> {
  if (files.some((file) => file.sessionId === id)) return null
  const matches = historyWorktree(worktree)
  let found: string | null = null
  for (const file of files) {
    if (!(await containsSubagent(file.path, id))) continue
    const root = await sessionHeader(file.path)
    if (root?.id !== file.sessionId || root.forkTrigger === "task") continue
    if (typeof root.cwd !== "string" || !isAbsolute(root.cwd)) continue
    if (!matches(root.cwd) && !matches(await realpath(root.cwd).catch(() => undefined))) continue
    if (found && found !== file.sessionId) return null
    found = file.sessionId
  }
  return found
}
