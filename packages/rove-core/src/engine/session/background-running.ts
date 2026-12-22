import { execFile } from "node:child_process"
import { realpath } from "node:fs/promises"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { type TranscriptOrigin, taskSessionId } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import type { BackgroundCommand } from "@sma1lboy/rove-core/types/engine.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

export interface Holder {
  readonly pid: number
  readonly pgid: number
  readonly ppid: number
}

export interface EngineTab {
  readonly id: string
  readonly vendor?: string
  readonly sessionId?: string | null
}

export type CommandOwner = TranscriptOrigin & { readonly worktreePath?: string | null; readonly vendor?: VendorId }

export async function tabCommands(task: CommandOwner, tab?: EngineTab): Promise<readonly BackgroundCommand[] | null> {
  const worktree = task.worktreePath
  if (!worktree) return []
  if (isRemoteWorkspace(worktree)) return null
  const vendor = (tab?.vendor ?? task.vendor) as VendorId | undefined
  if (!vendor) return []
  const entry = protocolEntry(vendor)
  if (!entry.backgroundCommands) return null
  const session = tab?.sessionId ?? (await taskSessionId(entry.history, worktree, task, tab?.id))
  return session ? entry.backgroundCommands(await entry.history.readHistory(session)) : []
}

export function parseLsof(out: string): Map<string, Holder[]> {
  const byPath = new Map<string, Holder[]>()
  let cur: { pid: number; pgid: number; ppid: number } | null = null
  for (const line of out.split("\n")) {
    const value = line.slice(1)
    if (line[0] === "p") cur = { pid: Number(value), pgid: 0, ppid: 0 }
    else if (!cur) continue
    else if (line[0] === "g") cur.pgid = Number(value)
    else if (line[0] === "R") cur.ppid = Number(value)
    else if (line[0] === "n" && !byPath.get(value)?.some((h) => h.pid === cur?.pid))
      byPath.set(value, [...(byPath.get(value) ?? []), { ...cur }])
  }
  return byPath
}

export function fileHolders(paths: readonly string[]): Promise<Map<string, Holder[]> | null> {
  return new Promise((done) => {
    execFile("lsof", ["-F", "pgRn", "--", ...paths], { timeout: 5000 }, (err, stdout) => {
      const unread = err && ((err as NodeJS.ErrnoException).code === "ENOENT" || err.killed)
      done(unread ? null : parseLsof(stdout))
    })
  })
}

export async function commandsRunning(task: CommandOwner, tabs: readonly EngineTab[]): Promise<boolean | "unknown"> {
  const all = await Promise.all(tabs.map((tab) => tabCommands(task, tab)))
  const open = all.flatMap((commands) => commands ?? []).filter((command) => command.status === "running")
  const files = open.flatMap(({ outputPath }) => outputPath ?? [])
  if (files.length < open.length) return true
  if (files.length > 0) {
    const paths = await Promise.all(files.map((path) => realpath(path).catch(() => path)))
    const held = await fileHolders(paths)
    if (!held || paths.some((path) => held.has(path))) return true
  }
  return all.includes(null) ? "unknown" : false
}
