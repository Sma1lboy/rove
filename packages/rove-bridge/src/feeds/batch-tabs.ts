import { listSessionsOrNull, openPtyHost } from "@sma1lboy/rove-api/cli/api/tabs/pty-delivery.ts"
import {
  engineProcessIn,
  engineUnknownIn,
  foregroundEngineIn,
  parsePsSnapshot,
  psSnapshot,
} from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { terminalTabsKey } from "@sma1lboy/rove-core/state/tabs-persistence.ts"
import {
  type TaskSessionRow,
  type TaskTabRow,
  joinTaskTabs,
  taskEngineArgv,
} from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { PtySessionExit, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { ptyScopeFor, unclaimedSessions } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { readPtyExitRecords } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import type { RoveOps } from "../rove-ops.ts"
import { BridgeError, type TabRow } from "../transport/protocol.ts"
import type { RowStatuses } from "./row-status.ts"

const MAX_BATCH = 200

function ownsSession(task: SerializedTask, key: string): boolean {
  if (key.startsWith(`${task.id}::`)) return true
  return task.ptyAlias ? key.startsWith(`${task.ptyAlias.taskId}::`) : false
}

export async function readLocalTabsBatch(
  client: RoveDaemonClient,
  taskIds: readonly string[],
  statuses: RowStatuses | null | undefined,
  toRows: (rows: readonly TaskTabRow[], status?: RowStatuses[string]["tabs"], vendor?: string) => TabRow[],
  localTasks?: () => readonly SerializedTask[],
  readState?: () => Record<string, unknown>,
): Promise<Record<string, TabRow[]>> {
  if (taskIds.length === 0) return {}
  const [tasksReply, listed] = await Promise.all([
    localTasks
      ? Promise.resolve({ tasks: localTasks() })
      : client.request<{ tasks: SerializedTask[] }>("task.list").catch(() => ({ tasks: [] as SerializedTask[] })),
    (async (): Promise<readonly (TaskSessionRow & { pid?: number | null })[] | null> => {
      const host = await openPtyHost()
      if (!host) return null
      try {
        return await listSessionsOrNull(host.rpc)
      } finally {
        host.close()
      }
    })(),
  ])
  const allTasks = tasksReply.tasks ?? []
  const byId = new Map(allTasks.map((task) => [task.id, task]))
  const wanted = taskIds.flatMap((id) => {
    const task = byId.get(id)
    return task ? [task] : []
  })
  if (wanted.length === 0) return {}

  const wantedOwners = new Set<string>()
  for (const task of wanted) {
    wantedOwners.add(task.id)
    if (task.ptyAlias) wantedOwners.add(task.ptyAlias.taskId)
  }
  const pids = new Set<number>()
  if (listed) {
    for (const s of listed) {
      if (s.alive && typeof s.pid === "number" && s.pid > 0) {
        const sep = s.key.indexOf("::")
        if (sep > 0 && wantedOwners.has(s.key.slice(0, sep))) pids.add(s.pid)
      }
    }
  }
  let psRows: ReturnType<typeof parsePsSnapshot> | null = null
  if (pids.size > 0) {
    try {
      psRows = parsePsSnapshot(await psSnapshot([...pids]))
    } catch {}
  }
  let exits: Readonly<Record<string, PtySessionExit>> = {}
  try {
    exits = readPtyExitRecords()
  } catch {}
  let stateFile: Record<string, unknown> = {}
  try {
    stateFile = readState ? readState() : loadStateFile()
  } catch {}

  const vendorByPid = new Map<number, string | null>()
  const vendorOf = (pid: number): string | null => {
    if (!psRows) return null
    if (vendorByPid.has(pid)) return vendorByPid.get(pid) ?? null
    const vendor = foregroundEngineIn(psRows, pid)?.vendor ?? null
    vendorByPid.set(pid, vendor)
    return vendor
  }

  const out: Record<string, TabRow[]> = {}
  for (const task of wanted) {
    const baseScope = ptyScopeFor(allTasks, task.id)
    const scope = task.ptyAlias ? { ...baseScope, alias: task.ptyAlias } : baseScope
    const visible = listed ? unclaimedSessions(listed, scope) : null
    const owned = (visible ?? []).filter((s) => ownsSession(task, s.key))
    const walkable = owned.filter((s) => s.alive && typeof s.pid === "number" && s.pid > 0)
    let liveVendors: Map<string, string | null> | undefined
    let engineAlive: Map<string, boolean> | undefined
    if (walkable.length > 0 && psRows !== null) {
      const argv = taskEngineArgv(task)
      const looked = walkable.filter((s) => !engineUnknownIn(psRows, s.pid as number, argv))
      liveVendors = new Map(looked.map((s) => [s.key, vendorOf(s.pid as number)]))
      engineAlive = new Map(looked.map((s) => [s.key, engineProcessIn(psRows, s.pid as number, argv)]))
    } else if (walkable.length === 0) {
      engineAlive = new Map()
    }
    const rawSnap = stateFile[terminalTabsKey(task.id)] as TabsState | undefined
    const snapshot = rawSnap && Array.isArray(rawSnap.tabs) ? rawSnap : undefined
    const joined = joinTaskTabs(snapshot, task.id, visible, exits, liveVendors, engineAlive)
    out[task.id] = toRows(joined, statuses?.[task.id]?.tabs, task.vendor)
  }
  return out
}

export async function batchTabs(
  ops: RoveOps,
  args: Readonly<Record<string, unknown>>,
): Promise<{ tabsByTask: Record<string, readonly TabRow[]> }> {
  const raw = args.taskIds
  if (
    !Array.isArray(raw) ||
    raw.length > MAX_BATCH ||
    !raw.every((id): id is string => typeof id === "string" && id.length > 0)
  ) {
    throw new BridgeError("BAD_ARGS", "taskIds must be an array of task ids")
  }
  const unique = [...new Set(raw)]
  if (unique.length === 0) return { tabsByTask: {} }
  if (ops.tabsBatch) return { tabsByTask: { ...(await ops.tabsBatch(unique)) } }
  const entries = await Promise.all(
    unique.map(async (taskId): Promise<[string, readonly TabRow[]] | null> => {
      try {
        return [taskId, await ops.tabs(taskId)]
      } catch {
        return null
      }
    }),
  )
  const tabsByTask: Record<string, readonly TabRow[]> = {}
  for (const entry of entries) if (entry) tabsByTask[entry[0]] = entry[1]
  return { tabsByTask }
}
