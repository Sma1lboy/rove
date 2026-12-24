import { type DaemonRpc, taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { DISPATCH_PROMPT_HEAD_CHARS } from "@sma1lboy/rove-daemon/daemon/stores/dispatch-ledger.ts"
import { resolvePtyOwner } from "@sma1lboy/rove-daemon/daemon/worktree/cwd-task.ts"

export type Dispatcher = NonNullable<SerializedTask["dispatcher"]>

export async function recordSend(
  daemon: DaemonRpc,
  sent: { taskId: string; tabId?: string; prompt: string; delivered: boolean; deliveryId?: string },
): Promise<void> {
  const self = await ownSession(daemon).catch(() => null)
  await daemon
    .request("dispatch.record", {
      taskId: sent.taskId,
      ...(sent.tabId ? { tabId: sent.tabId } : {}),
      promptHead: sent.prompt.slice(0, DISPATCH_PROMPT_HEAD_CHARS),
      delivered: sent.delivered,
      ...(sent.deliveryId ? { deliveryId: sent.deliveryId } : {}),
      ...(self ? { fromTaskId: self.taskId, fromTabId: self.tabId } : {}),
    })
    .catch(() => {})
}

export interface SelfSessionProbe {
  sessions(): Promise<readonly { key: string; pid: number | null; alive: boolean }[]>
  ps(anchors?: readonly number[]): Promise<string>
  pid: number
}

let selfSessionOnce: Promise<Dispatcher | null> | undefined

let identityWarning: string | null = null

async function realProbe(): Promise<SelfSessionProbe> {
  const [{ openHostedSessionHost, listHostedSessions }, { psSnapshot }] = await Promise.all([
    import("@sma1lboy/rove-core/engine/session/hosted-session.ts"),
    import("@sma1lboy/rove-core/engine/session/foreground.ts"),
  ])
  return {
    sessions: async () => {
      const host = await openHostedSessionHost()
      if (!host) return []
      try {
        return await listHostedSessions(host.rpc)
      } finally {
        host.close()
      }
    },
    ps: psSnapshot,
    pid: process.pid,
  }
}

export async function verifiedSelfSession(
  env: NodeJS.ProcessEnv = process.env,
  probe?: SelfSessionProbe,
): Promise<Dispatcher | null> {
  if (!probe && selfSessionOnce) return selfSessionOnce
  const run = resolveSelfSession(env, probe)
  selfSessionOnce = run
  return run
}

export function resetVerifiedSelfSession(): void {
  selfSessionOnce = undefined
}

export const GROUP_REPLY_TAB = "group"

async function groupSelf(probe?: SelfSessionProbe): Promise<Dispatcher | null> {
  const { liveGroupRuns } = await import("@sma1lboy/rove-core/bots/group-run-record.ts")
  const runs = liveGroupRuns()
  if (!runs.length) return null
  try {
    const p = probe ?? (await realProbe())
    const { hasAncestor, parsePsSnapshot } = await import("@sma1lboy/rove-core/engine/session/foreground.ts")
    const rows = parsePsSnapshot(await p.ps())
    const run = runs.find(
      (r) => rows.find((row) => row.pid === r.pid)?.args.includes(r.nonce) && hasAncestor(rows, p.pid, r.pid),
    )
    if (!run) return null
    const group = { id: run.groupId, seq: run.seq, botId: run.botId, ...(run.thread && { thread: run.thread }) }
    return { taskId: run.botTaskId, tabId: GROUP_REPLY_TAB, group }
  } catch {
    return null
  }
}

async function sessionGroup(taskId: string, tabId: string): Promise<Pick<Dispatcher, "group">> {
  const { GROUP_TAB_PREFIX, isGroupTab } = await import("@sma1lboy/rove-daemon/daemon/tasks/group-tab.ts")
  if (!isGroupTab(tabId)) return {}
  const { listBots } = await import("@sma1lboy/rove-core/bots/store.ts")
  const { readMemberSession } = await import("@sma1lboy/rove-core/bots/group-session.ts")
  const id = tabId.slice(GROUP_TAB_PREFIX.length)
  const bot = listBots().find((b) => b.taskId === taskId)
  if (!bot || !/^[a-f0-9-]{36}$/.test(id)) return {}
  return { group: { id, seq: readMemberSession(id, taskId).trigger ?? 0, botId: bot.id } }
}

async function resolveSelfSession(env: NodeJS.ProcessEnv, probe?: SelfSessionProbe): Promise<Dispatcher | null> {
  const taskId = env.ROVE_TASK_ID
  if (!taskId) return groupSelf(probe)
  const tabId = env.ROVE_TAB_ID || "tab-1"
  try {
    const p = probe ?? (await realProbe())
    const key = `${taskId}::${tabId}`
    const session = (await p.sessions()).find((s) => s.key === key && s.alive)
    if (session?.pid) {
      const { hasAncestor, parsePsSnapshot } = await import("@sma1lboy/rove-core/engine/session/foreground.ts")
      if (hasAncestor(parsePsSnapshot(await p.ps([session.pid, p.pid])), p.pid, session.pid)) {
        identityWarning = null
        return { taskId, tabId, ...(await sessionGroup(taskId, tabId)) }
      }
    }
  } catch {}
  identityWarning = `$ROVE_TASK_ID/$ROVE_TASK_ID names task ${taskId} ${tabId}, but this process is not running inside that tab (an inherited env, not an identity) — dispatcher/peer provenance omitted`
  return null
}

export function takeIdentityWarning(): string | null {
  const warning = identityWarning
  identityWarning = null
  return warning
}

export async function ownSession(
  daemon: DaemonRpc,
  env: NodeJS.ProcessEnv = process.env,
  probe?: SelfSessionProbe,
): Promise<Dispatcher | null> {
  const self = await verifiedSelfSession(env, probe)
  if (!self) return null
  const tasks = await taskRows(daemon, ["id", "ptyAlias"]).catch(() => [])
  return { ...self, taskId: resolvePtyOwner(tasks, self.taskId, self.tabId) }
}

export async function dispatcherEnvPayload(
  daemon: DaemonRpc,
  env: NodeJS.ProcessEnv = process.env,
  probe?: SelfSessionProbe,
): Promise<Record<string, string>> {
  const self = await ownSession(daemon, env, probe)
  if (!self) return {}
  return {
    dispatcherTaskId: self.taskId,
    dispatcherTabId: self.tabId,
    ...(self.group && { dispatcherGroup: JSON.stringify(self.group) }),
  }
}

export interface OwnReplyRoute {
  self: Dispatcher
  dispatcher: Dispatcher | null
}

export async function readOwnDispatcher(daemon: DaemonRpc): Promise<OwnReplyRoute | null> {
  const self = await ownSession(daemon)
  if (!self) return null
  try {
    const res = await daemon.request<{ task: SerializedTask }>("task.get", { taskId: self.taskId })
    return { self, dispatcher: res.task.dispatcher ?? null }
  } catch {
    return { self, dispatcher: null }
  }
}
