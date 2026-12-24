import { highlightedOption } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import {
  listHostedSessionsOrNull,
  openHostedSessionHost,
} from "@sma1lboy/rove-core/engine/session/hosted-session-host.ts"
import { type TaskSessionRow, joinTaskTabs, readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { tabPtyKey, tabPtyKeyFor } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { PtySessionExit } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import {
  type AliasRef,
  type AliasTask,
  aliasKey,
  isUnderKey,
  unclaimedSessions,
} from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { resolvePtyOwner } from "@sma1lboy/rove-daemon/daemon/worktree/cwd-task.ts"
import { handlePtyList } from "../handlers/handler-helpers.ts"
import { hasLiveEngineTab } from "../tabs/task-running.ts"
import type { ApiRuntime } from "../verbs/types.ts"

async function readLiveTaskIds(tasks: readonly AliasTask[]): Promise<ReadonlySet<string> | null> {
  const listed = (await handlePtyList()) as { sessions?: readonly { key?: string; alive?: boolean }[] | null }
  if (!listed?.sessions) return null
  const live = new Set<string>()
  for (const row of listed.sessions) {
    if (row.alive === false || typeof row.key !== "string") continue
    const [taskId, tabId] = row.key.split("::")
    if (taskId) live.add(resolvePtyOwner(tasks, taskId, tabId))
  }
  return live
}

const taskTabs: ApiRuntime["taskTabs"] = async (taskId, engineArgv, scope) => {
  let listed: readonly (TaskSessionRow & { pid?: number | null })[] | null = null
  const host = await openHostedSessionHost()
  if (host) {
    try {
      listed = await listHostedSessionsOrNull(host.rpc)
    } finally {
      host.close()
    }
  }
  const visible = listed ? unclaimedSessions(listed, scope) : null
  const sessions = visible ?? []
  const hostReachable = listed !== null
  const snapshot = readTabsSnapshot(taskId)
  const ownerOf = (key: string) => key.split("::")[0]
  const owners = new Set([
    taskId,
    scope?.alias?.taskId,
    ...(snapshot?.tabs ?? []).map((t) => ownerOf(tabPtyKeyFor(taskId, t))),
  ])
  let liveVendors: Map<string, string | null> | undefined
  let engineAlive: Map<string, boolean> | undefined
  try {
    const { engineProcessIn, foregroundEngineIn, parsePsSnapshot, psSnapshot } = await import(
      "@sma1lboy/rove-core/engine/session/foreground.ts"
    )
    const walkable = sessions.filter(
      (s) => s.alive && typeof s.pid === "number" && s.pid > 0 && owners.has(ownerOf(s.key)),
    )
    if (walkable.length > 0) {
      const rows = parsePsSnapshot(await psSnapshot(walkable.map((s) => s.pid as number)))
      liveVendors = new Map(walkable.map((s) => [s.key, foregroundEngineIn(rows, s.pid as number)?.vendor ?? null]))
      engineAlive = new Map(walkable.map((s) => [s.key, engineProcessIn(rows, s.pid as number, engineArgv)]))
    } else {
      engineAlive = new Map()
    }
  } catch {}
  let exits: Readonly<Record<string, PtySessionExit>> = {}
  try {
    exits = (await import("@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts")).readPtyExitRecords()
  } catch {}
  const sessionIds = new Map(
    (snapshot?.tabs ?? []).map((t) => [t.id, (t as { sessionId?: string | null }).sessionId ?? undefined]),
  )
  return {
    tabs: joinTaskTabs(snapshot, taskId, visible, exits, liveVendors, engineAlive).map((row) => {
      const sessionId = sessionIds.get(row.id)
      return sessionId ? { ...row, sessionId } : row
    }),
    running: hostReachable
      ? hasLiveEngineTab(
          snapshot,
          scope?.alias?.taskId ?? taskId,
          scope?.alias ? sessions.filter((s) => isUnderKey(s.key, aliasKey(scope.alias as AliasRef))) : sessions,
          engineAlive,
          engineArgv?.[0],
        )
      : null,
  }
}

export const runtimeTabs: Pick<ApiRuntime, "liveTaskIds" | "isTaskRunning" | "menuOption" | "taskTabs"> = {
  liveTaskIds: readLiveTaskIds,
  isTaskRunning: async (taskId, engineArgv, scope) => (await taskTabs(taskId, engineArgv, scope)).running,
  taskTabs,
  menuOption: async (task, tabId) => {
    const host = await openHostedSessionHost()
    if (!host) return undefined
    try {
      return await highlightedOption(host.rpc, tabPtyKey(task.id, tabId), task.vendor)
    } finally {
      host.close()
    }
  },
}
