import { execFile } from "node:child_process"
import { open, realpath, stat } from "node:fs/promises"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { taskSessionId } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { BackgroundCommand } from "@sma1lboy/rove-core/types/engine.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { taskId, text } from "../args.ts"
import type { BridgeApi, OpTable } from "../types.ts"

const KEEP_MS = 10 * 60_000
const MAX_ROWS = 20
const TAIL_BYTES = 64 * 1024
const TAIL_LINES = 400
const TERM_WAIT_MS = 3000
const ID = /^[\w-]{1,64}$/

export interface Holder {
  readonly pid: number
  readonly pgid: number
  readonly ppid: number
}

export interface BackgroundRow {
  readonly id: string
  readonly command: string
  readonly startedAt: number
  readonly status: BackgroundCommand["status"] | "ended"
  readonly endedAt?: number
  readonly exitCode?: number
}

export interface BackgroundDeps {
  commands(api: BridgeApi, taskId: string): Promise<readonly BackgroundCommand[]>
  holders(paths: readonly string[]): Promise<ReadonlyMap<string, readonly Holder[]> | null>
  mtime(path: string): Promise<number | null>
  tail(path: string): Promise<{ text: string; truncated: boolean }>
  signal(pgid: number, signal: "SIGTERM" | "SIGKILL" | 0): boolean
  sleep(ms: number): Promise<void>
  now(): number
  readonly ownGroup: number
}

async function sessionCommands(api: BridgeApi, id: string): Promise<readonly BackgroundCommand[]> {
  if (api.machineOf?.(id) !== undefined) return []
  const task = (await api.rpc<{ task: SerializedTask }>("task.get", { taskId: id })).task
  const worktree = task.worktreePath
  if (!worktree || isRemoteWorkspace(worktree)) return []
  const tab = canonicalEngineTab(readTabsSnapshot(id)?.tabs ?? [])
  const vendor = ((tab?.kind === "engine" ? tab.vendor : undefined) ?? task.vendor) as VendorId | undefined
  if (!vendor) return []
  const entry = protocolEntry(vendor)
  if (!entry.backgroundCommands) return []
  const pinned = tab?.kind === "engine" ? tab.sessionId : undefined
  const session = pinned ?? (await taskSessionId(entry.history, worktree, task, tab?.id))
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

function lsof(paths: readonly string[]): Promise<Map<string, Holder[]> | null> {
  return new Promise((done) => {
    execFile("lsof", ["-F", "pgRn", "--", ...paths], { timeout: 5000 }, (err, stdout) => {
      done(err && (err as NodeJS.ErrnoException).code === "ENOENT" ? null : parseLsof(stdout))
    })
  })
}

async function readTail(path: string): Promise<{ text: string; truncated: boolean }> {
  const file = await open(path, "r").catch(() => null)
  if (!file) return { text: "", truncated: false }
  try {
    const { size } = await file.stat()
    const from = Math.max(0, size - TAIL_BYTES)
    const buf = Buffer.alloc(size - from)
    await file.read(buf, 0, buf.length, from)
    const lines = buf.toString("utf8").split("\n")
    if (from > 0) lines.shift()
    return { text: lines.slice(-TAIL_LINES).join("\n"), truncated: from > 0 || lines.length > TAIL_LINES }
  } finally {
    await file.close()
  }
}

const realDeps: BackgroundDeps = {
  commands: sessionCommands,
  holders: lsof,
  mtime: (path) =>
    stat(path).then(
      (s) => Math.round(s.mtimeMs),
      () => null,
    ),
  tail: readTail,
  signal(pgid, signal) {
    try {
      process.kill(-pgid, signal)
      return true
    } catch {
      return false
    }
  },
  sleep: (ms) => Bun.sleep(ms),
  now: Date.now,
  ownGroup: process.pid,
}

const real = (path: string): Promise<string> => realpath(path).catch(() => path)

export function backgroundOps(deps: BackgroundDeps = realDeps): OpTable {
  const stoppedHere = new Set<string>()

  async function one(api: BridgeApi, args: Readonly<Record<string, unknown>>): Promise<BackgroundCommand> {
    const id = text(args, "id", 64)
    if (!ID.test(id)) throw new BridgeError("BAD_ARGS", "id is not a background command id")
    const cmd = (await deps.commands(api, taskId(args))).find((c) => c.id === id)
    if (!cmd) throw new BridgeError("NOT_FOUND", `no background command ${id} in this session`)
    return cmd
  }

  return {
    "background.list": {
      kind: "read",
      destructive: false,
      wraps:
        "engine backgroundCommands(history) + lsof on each output file: the session's background commands that are running or ended in the last 10 minutes",
      async run(args, { api }) {
        const all = await deps.commands(api, taskId(args)).catch(() => [])
        const now = deps.now()
        const open = all.filter((c) => c.status === "running")
        const paths = new Map(await Promise.all(open.map(async (c) => [c.id, await real(c.outputPath)] as const)))
        const held = open.length > 0 ? await deps.holders([...paths.values()]) : null
        const rows: BackgroundRow[] = []
        for (const c of all) {
          const row = { id: c.id, command: c.command, startedAt: Date.parse(c.startedAt) }
          const alive = c.status === "running" && (!held || (held.get(paths.get(c.id) ?? "")?.length ?? 0) > 0)
          if (alive) {
            rows.push({ ...row, status: "running" })
            continue
          }
          const endedAt = c.endedAt ? Date.parse(c.endedAt) : await deps.mtime(c.outputPath)
          if (endedAt === null || now - endedAt > KEEP_MS) continue
          const status = stoppedHere.has(c.id) ? "stopped" : c.status === "running" ? "ended" : c.status
          rows.push({ ...row, status, endedAt, ...(c.exitCode === undefined ? {} : { exitCode: c.exitCode }) })
        }
        return { commands: rows.slice(-MAX_ROWS) }
      },
    },

    "background.output": {
      kind: "read",
      destructive: false,
      wraps: "the last 64 KB / 400 lines of a background command's output file, as the engine names it",
      async run(args, { api }) {
        return deps.tail((await one(api, args)).outputPath)
      },
    },

    "background.stop": {
      kind: "write",
      destructive: true,
      wraps:
        "SIGTERM, then SIGKILL after 3s, to the process group of the shell that writes the output file; the engine sees its child exit and reports the command as failed",
      async run(args, { api }) {
        const cmd = await one(api, args)
        const path = await real(cmd.outputPath)
        const holders = (await deps.holders([path]))?.get(path) ?? []
        const leaders = holders.filter(
          (h) =>
            h.pid === h.pgid && h.pgid !== deps.ownGroup && !holders.some((o) => o.ppid === h.pid && o.pid === o.pgid),
        )
        if (leaders.length === 0) throw new BridgeError("NOT_RUNNING", "this command is no longer running")
        stoppedHere.add(cmd.id)
        for (const { pgid } of leaders) deps.signal(pgid, "SIGTERM")
        for (let waited = 0; waited < TERM_WAIT_MS; waited += 100) {
          if (!leaders.some(({ pgid }) => deps.signal(pgid, 0))) return {}
          await deps.sleep(100)
        }
        for (const { pgid } of leaders) deps.signal(pgid, "SIGKILL")
        return {}
      },
    },
  }
}

export const BACKGROUND_OPS: OpTable = backgroundOps()
