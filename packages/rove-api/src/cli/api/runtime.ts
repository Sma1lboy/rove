import { engineLaunchArgv, withPinnedSessionId } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { resolvePtyOwner } from "@sma1lboy/rove-daemon/daemon/cwd-task"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/platform-shell"
import type { PtySessionExit } from "@sma1lboy/rove-daemon/daemon/protocol"
import {
  type AliasRef,
  type AliasTask,
  aliasKey,
  isUnderKey,
  unclaimedSessions,
} from "@sma1lboy/rove-daemon/daemon/pty-alias"

import { type DaemonRpc, resolveActiveTaskId } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { launchReposOf, trustExtraRepos } from "@sma1lboy/rove-core/engine/multi-repo-launch.ts"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session-launch.ts"
import { trustEngineWorktree } from "@sma1lboy/rove-core/engine/trust-worktree.ts"
import { persistedMaxLiveEngines } from "@sma1lboy/rove-core/state/engine-limit.ts"
import { fetchHeadlessGatewayEnv } from "@sma1lboy/rove-core/state/provider-gateway.ts"
import {
  inspectRepo,
  isGitRepo,
  isRemoteRepoKey,
  isValidBranchName,
  resolveMainRepoRoot,
} from "@sma1lboy/rove-core/state/repos.ts"
import { type TerminalTab, tabPtyKeyFor } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"

export { resolveActiveTaskId }
import {
  type TaskSessionRow,
  closeTabsSnapshot,
  joinTaskTabs,
  markCliTabSession,
  publishCliTabSnapshot,
  readDaemonTabs,
  readTabsSnapshot,
} from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { deliverToExactTab } from "./exact-tab-delivery.ts"
import { handlePtyList } from "./handler-helpers.ts"
import {
  deliverHostedPrompt,
  killTaskSessions,
  listSessions,
  listSessionsOrNull,
  openPtyHost,
  taskKeys,
} from "./pty-delivery.ts"
import { ptyScopeOf } from "./pty-scope.ts"
import { ensureHostFor, sessionFailed } from "./session-failed.ts"
import { launchTab } from "./tab-launch.ts"
import { openNewTab } from "./tab-new.ts"
import { restoredTabLaunch } from "./tab-respawn.ts"
import { reviveTab } from "./tab-revive.ts"
import { splitTab } from "./tab-split.ts"
import { hasLiveEngineTab } from "./task-running.ts"
import { ApiError, type ApiRuntime, type DeliveredPrompt, type PromptDeliveryOps, type PromptTarget } from "./types.ts"

async function ensureWorktree(client: DaemonRpc, target: PromptTarget): Promise<string> {
  if (target.worktreePath) return target.worktreePath
  const res = await client.request<{ worktreePath: string }>("task.ensureWorktree", { taskId: target.id })
  if (!res.worktreePath) throw new ApiError(`task ${target.id} has no worktree`, "NO_WORKTREE")
  return res.worktreePath
}

async function deliverHosted(
  client: DaemonRpc,
  target: PromptTarget,
  worktree: string,
  prompt: string,
): Promise<DeliveredPrompt> {
  const host = await ensureHostFor(
    target.id,
    "no PTY host to run the engine in — nothing was started; check `rove daemon status`, then retry the same send",
  )
  try {
    if (target.tab) {
      const engineBin = engineLaunchArgv({
        command: target.command,
        vendor: target.vendor,
        effort: target.modelEffort,
        model: target.model,
      })[0]
      const tabId = target.tab
      const respawnRepos = target.respawn && target.multiRepo ? await launchReposOf(client, target.id) : undefined
      const respawnGateway = target.respawn ? await fetchHeadlessGatewayEnv(client) : undefined
      return await deliverToExactTab(host.rpc, target.id, tabId, worktree, prompt, {
        engineBin,
        maxLiveEngines: persistedMaxLiveEngines(),
        ...(target.respawn
          ? {
              respawn: () =>
                restoredTabLaunch(
                  { ...target, repos: respawnRepos },
                  tabId,
                  worktree,
                  resolveSessionShell(),
                  respawnGateway,
                ),
            }
          : {}),
      })
    }
    const { argv, sessionId } = withPinnedSessionId(
      engineLaunchArgv({
        command: target.command,
        vendor: target.vendor,
        effort: target.modelEffort,
        model: target.model,
      }),
      target.vendor,
    )
    trustEngineWorktree(target.vendor, worktree)
    const repos = target.multiRepo ? await launchReposOf(client, target.id) : undefined
    trustExtraRepos(target.vendor, repos)
    const gateway = await fetchHeadlessGatewayEnv(client)
    const launch = buildEngineSessionLaunch({
      task: { id: target.id, kind: target.kind, vendor: target.vendor, repo: target.repo, repos },
      worktreePath: worktree,
      shell: resolveSessionShell(),
      argv,
      promptIntent: target.newTask ? { kind: "new-task", prompt } : { kind: "explicit", prompt },
      ...(gateway ? { gateway } : {}),
    })
    const result = await deliverHostedPrompt(
      host.rpc,
      {
        id: target.id,
        engineBin: argv[0],
        scope: await ptyScopeOf(client, { id: target.id }),
        ...(target.firstConversation ? { firstConversation: true } : {}),
      },
      worktree,
      prompt,
      launch,
      {
        maxLiveEngines: persistedMaxLiveEngines(),
        retryArgs: ["api", "send", "--task-id", target.id, "--plain", "--prompt", prompt],
      },
    )
    if (result.started && !result.delivered) {
      throw sessionFailed(
        target.id,
        `failed to start hosted engine session for ${target.id}`,
        "the session was created but no engine ran in it — fix the task's launch command (`api update --command`), then retry the send",
        {
          session: result.session,
          engineReady: result.engineReady,
          ...(result.reason ? { reason: result.reason } : {}),
        },
      )
    }
    await publishCliTabSnapshot(client, target.id, result.started ? sessionId : undefined)
    if (result.started && sessionId) {
      const startedTab = result.session.split("::")[1]
      if (startedTab) await markCliTabSession(client, target.id, startedTab, sessionId)
    }
    return result
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw sessionFailed(
      target.id,
      `hosted engine session failed for ${target.id}: ${error instanceof Error ? error.message : String(error)}`,
      "the hosted session threw while starting or delivering — read its terminal tail for the cause, then retry the send",
    )
  } finally {
    host.close()
  }
}

const realPromptDeliveryOps: PromptDeliveryOps = { deliverHosted }

async function closeHeadlessTerminalTab(
  client: DaemonRpc,
  taskId: string,
  tabId: string,
): Promise<{ kind: TerminalTab["kind"]; wasAlive: boolean }> {
  const host = await openPtyHost()
  try {
    const sessions = host ? await listSessions(host.rpc) : []
    const snapshot = await readDaemonTabs(client, taskId)
    const saved = snapshot?.tabs.find((tab) => tab.id === tabId)
    const directKey = `${taskId}::${tabId}`
    const unregisteredAlive = sessions.some((session) => session.key === directKey && session.alive)
    if (!saved && !unregisteredAlive) {
      throw new ApiError(`tab ${tabId} does not exist on task ${taskId}`, "TAB_NOT_FOUND", {
        hint: "refresh the task's tab ids with get-task, then retry with one of its .tabs[].id values",
        nextCommandArgs: ["api", "get-task", "--task-id", taskId],
      })
    }

    const closing = saved ? await closeTabsSnapshot(client, taskId, tabId) : undefined
    if (saved && !closing) {
      throw new ApiError(`tab ${tabId} no longer exists on task ${taskId}`, "TAB_NOT_FOUND", {
        hint: "the tab closed while this command was running; refresh with get-task before retrying",
        nextCommandArgs: ["api", "get-task", "--task-id", taskId],
      })
    }

    const baseKey = closing ? tabPtyKeyFor(taskId, closing) : directKey
    const ownsBase = !(closing?.kind === "engine" && closing.ptyTask && closing.ptyTask.tabId === undefined)
    const keys = ownsBase
      ? sessions
          .filter((session) => session.key === baseKey || session.key.startsWith(`${baseKey}::`))
          .map((session) => session.key)
      : []
    const wasAlive = sessions.some((session) => keys.includes(session.key) && session.alive)
    if (host) await killTaskSessions(host.rpc, keys)
    return { kind: closing?.kind ?? "engine", wasAlive }
  } finally {
    host?.close()
  }
}

export async function deliverPrompt(
  client: DaemonRpc,
  target: PromptTarget,
  prompt: string,
  ops: PromptDeliveryOps = realPromptDeliveryOps,
): Promise<DeliveredPrompt> {
  const worktree = await ensureWorktree(client, target)

  if (target.newTask) {
    await client.request("task.observeLanguage", { taskId: target.id, text: prompt }).catch(() => {})
  }

  const hosted = await ops.deliverHosted(client, target, worktree, prompt)
  if (!hosted)
    throw sessionFailed(
      target.id,
      `failed to start hosted engine session for ${target.id}`,
      "delivery returned nothing — the task exists but has no session; start a conversation in it with `api add --parent <id> --no-worktree`",
    )
  return hosted
}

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

export const defaultApiRuntime: ApiRuntime = {
  liveTaskIds: readLiveTaskIds,
  isTaskRunning: async (taskId, engineArgv, scope) =>
    (await defaultApiRuntime.taskTabs(taskId, engineArgv, scope)).running,
  taskTabs: async (taskId, engineArgv, scope) => {
    let listed: readonly (TaskSessionRow & { pid?: number | null })[] | null = null
    const host = await openPtyHost()
    if (host) {
      try {
        listed = await listSessionsOrNull(host.rpc)
      } finally {
        host.close()
      }
    }
    const visible = listed ? unclaimedSessions(listed, scope) : null
    const sessions = visible ?? []
    const hostReachable = listed !== null
    let liveVendors: Map<string, string | null> | undefined
    let engineAlive: Map<string, boolean> | undefined
    try {
      const { engineProcessIn, foregroundEngineIn, parsePsSnapshot, psSnapshot } = await import(
        "@sma1lboy/rove-core/engine/foreground.ts"
      )
      const walkable = sessions.filter((s) => s.alive && typeof s.pid === "number" && s.pid > 0)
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
      exits = (await import("@sma1lboy/rove-daemon/daemon/pty-exit-store")).readPtyExitRecords()
    } catch {}
    const snapshot = readTabsSnapshot(taskId)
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
  },
  closeTerminalTab: closeHeadlessTerminalTab,
  deliverPrompt: (client, target, prompt) => deliverPrompt(client, target, prompt),
  openTab: async (client, target, kind, opts) =>
    openNewTab(client, target, await ensureWorktree(client, target), kind, opts),
  launchTab: (client, spec) =>
    launchTab(client, spec, (taskId, tabId, worktree, pane) =>
      splitTab(client, taskId, tabId, worktree, {
        kind: "open",
        orientation: "row",
        from: "",
        command: { argv: pane.argv, title: pane.title },
      }),
    ),
  splitTab,
  reviveTab,
  resolveRepoRoot: async (absPath) => resolveMainRepoRoot(absPath),
  inspectRepo: (absPath) => inspectRepo(absPath),
  isUsableRepo: async (absPath) => isRemoteRepoKey(absPath) || isGitRepo(absPath),
  isValidBranchName: async (branch) => isValidBranchName(branch),
  defaultVendor: async () => {
    const { getGlobalDefaultVendor, getLastActiveVendor } = await import("@sma1lboy/rove-core/state/vendor-prefs.ts")
    return getLastActiveVendor() ?? getGlobalDefaultVendor()
  },
  readWorktreeChanges: async (worktreePath) =>
    (await import("@sma1lboy/rove-client/worktree/worktree-changes.ts")).readWorktreeChanges(worktreePath),
  readBranchSignals: async (worktreePath, recordedBaseRef) =>
    (await import("./branch-signals.ts")).readBranchSignals(worktreePath, recordedBaseRef),
  tearDownSession: async (taskId, scope) => {
    const host = await openPtyHost()
    if (host) {
      try {
        await killTaskSessions(host.rpc, taskKeys(await listSessions(host.rpc), taskId, scope))
      } catch {
      } finally {
        host.close()
      }
    }
  },
  listeningPorts: async () => (await import("./listening-ports.ts")).scanListeningPorts(),
  measureCheckout: async (path) => {
    const { measureCheckout } = await import("@sma1lboy/rove-core/orchestrator/worktree/disk-usage.ts")
    const { execHostForWorktreePath } = await import("@sma1lboy/rove-core/exec/resolve.ts")
    return measureCheckout(execHostForWorktreePath(path), path)
  },
}
