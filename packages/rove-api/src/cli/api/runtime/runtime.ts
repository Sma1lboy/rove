import { engineLaunchArgv, withPinnedSessionId } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"

import { type DaemonRpc, resolveActiveTaskId } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { launchReposOf, trustExtraRepos } from "@sma1lboy/rove-core/engine/core/multi-repo-launch.ts"
import { trustEngineWorktree } from "@sma1lboy/rove-core/engine/core/trust-worktree.ts"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { startFailureText } from "@sma1lboy/rove-core/engine/session/start-failure.ts"
import { fetchHeadlessGatewayEnv } from "@sma1lboy/rove-core/state/integrations/provider-gateway.ts"
import { persistedMaxLiveEngines } from "@sma1lboy/rove-core/state/prefs/engine-limit.ts"
import {
  inspectRepo,
  isGitRepo,
  isRemoteRepoKey,
  isValidBranchName,
  resolveMainRepoRoot,
} from "@sma1lboy/rove-core/state/repos/repos.ts"
import { type TerminalTab, tabPtyKeyFor } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"

export { resolveActiveTaskId }
import {
  closeTabsSnapshot,
  markCliTabSession,
  publishCliTabSnapshot,
  readDaemonTabs,
  whenReopened,
} from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { deliverToExactTab } from "../tabs/exact-tab-delivery.ts"
import { deliverHostedPrompt, killTaskSessions, listSessions, openPtyHost, taskKeys } from "../tabs/pty-delivery.ts"
import { ptyScopeOf } from "../tabs/pty-scope.ts"
import { ensureHostFor, sessionFailed } from "../tabs/session-failed.ts"
import { restoredTabLaunch } from "../tabs/tab-respawn.ts"
import {
  ApiError,
  type ApiRuntime,
  type DeliveredPrompt,
  type PromptDeliveryOps,
  type PromptTarget,
} from "../verbs/types.ts"
import { runtimeTabs } from "./runtime-tabs.ts"

async function ensureWorktree(client: DaemonRpc, target: PromptTarget): Promise<string> {
  if (target.worktreePath) return target.worktreePath
  const res = await client.request<{ worktreePath: string }>("task.ensureWorktree", { taskId: target.id })
  if (!res.worktreePath) throw new ApiError(`task ${target.id} has no worktree`, "NO_WORKTREE")
  return res.worktreePath
}

async function deliverHostedExactTab(
  client: DaemonRpc,
  rpc: Parameters<typeof deliverToExactTab>[0],
  target: PromptTarget,
  tabId: string,
  worktree: string,
  prompt: string,
): Promise<DeliveredPrompt> {
  const engineBin = engineLaunchArgv({
    command: target.command,
    vendor: target.vendor,
    effort: target.modelEffort,
    model: target.model,
  })[0]
  return deliverToExactTab(rpc, target.id, tabId, worktree, prompt, {
    engineBin,
    vendor: async () => {
      const row = (await readDaemonTabs(client, target.id).catch(() => undefined))?.tabs.find((tab) => tab.id === tabId)
      return (row?.kind === "engine" ? row.vendor : undefined) ?? target.vendor
    },
    maxLiveEngines: persistedMaxLiveEngines(),
    respawnOnlyEvicted: !target.respawn,
    respawn: async () =>
      restoredTabLaunch(
        { ...target, repos: target.multiRepo ? await launchReposOf(client, target.id) : undefined },
        tabId,
        worktree,
        resolveSessionShell(),
        await fetchHeadlessGatewayEnv(client),
      ),
  })
}

async function deliverHostedCanonical(
  client: DaemonRpc,
  rpc: Parameters<typeof deliverHostedPrompt>[0],
  target: PromptTarget,
  worktree: string,
  prompt: string,
): Promise<DeliveredPrompt> {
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
    task: {
      id: target.id,
      kind: target.kind,
      vendor: target.vendor,
      ...(target.profile ? { profile: target.profile } : {}),
      repo: target.repo,
      repos,
    },
    worktreePath: worktree,
    shell: resolveSessionShell(),
    argv,
    promptIntent: target.newTask ? { kind: "new-task", prompt } : { kind: "explicit", prompt },
    ...(gateway ? { gateway } : {}),
  })
  const result = await deliverHostedPrompt(
    rpc,
    {
      id: target.id,
      vendor: target.vendor,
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
      result.failure ? startFailureText(result.failure) : `failed to start hosted engine session for ${target.id}`,
      "the session was created but no engine ran in it — fix the task's launch command (`api update --command`), then retry the send",
      {
        session: result.session,
        engineReady: result.engineReady,
        ...(result.reason ? { reason: result.reason } : {}),
        ...(result.failure ? { failure: result.failure } : {}),
      },
    )
  }
  await publishCliTabSnapshot(client, target.id, result.started ? sessionId : undefined)
  if (result.started && sessionId) {
    const startedTab = result.session.split("::")[1]
    if (startedTab) await markCliTabSession(client, target.id, startedTab, sessionId)
  }
  return result
}

async function deliverHosted(
  client: DaemonRpc,
  target: PromptTarget,
  worktree: string,
  prompt: string,
): Promise<DeliveredPrompt> {
  await whenReopened(client, target.id, target.tab)
  const host = await ensureHostFor(
    target.id,
    "no PTY host to run the engine in — nothing was started; check `rove daemon status`, then retry the same send",
  )
  try {
    if (target.tab) return await deliverHostedExactTab(client, host.rpc, target, target.tab, worktree, prompt)
    return await deliverHostedCanonical(client, host.rpc, target, worktree, prompt)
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

export const defaultApiRuntime: ApiRuntime = {
  ...runtimeTabs,
  closeTerminalTab: closeHeadlessTerminalTab,
  deliverPrompt: (client, target, prompt) => deliverPrompt(client, target, prompt),
  openTab: async (client, target, kind, opts) =>
    (await import("../tabs/tab-new.ts")).openNewTab(client, target, await ensureWorktree(client, target), kind, opts),
  launchTab: async (client, spec) => {
    const [{ launchTab }, { splitTab }] = await Promise.all([
      import("../tabs/tab-launch.ts"),
      import("../tabs/tab-split.ts"),
    ])
    return launchTab(client, spec, (taskId, tabId, worktree, pane) =>
      splitTab(client, taskId, tabId, worktree, {
        kind: "open",
        orientation: "row",
        from: "",
        command: { argv: pane.argv, title: pane.title },
      }),
    )
  },
  splitTab: async (...args) => (await import("../tabs/tab-split.ts")).splitTab(...args),
  reviveTab: async (...args) => (await import("../tabs/tab-revive.ts")).reviveTab(...args),
  resolveRepoRoot: async (absPath) => resolveMainRepoRoot(absPath),
  inspectRepo: (absPath) => inspectRepo(absPath),
  isUsableRepo: async (absPath) => isRemoteRepoKey(absPath) || isGitRepo(absPath),
  isValidBranchName: async (branch) => isValidBranchName(branch),
  defaultVendor: async () => {
    const { getGlobalDefaultVendor, getLastActiveVendor } = await import(
      "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
    )
    return getLastActiveVendor() ?? getGlobalDefaultVendor()
  },
  readWorktreeChanges: async (worktreePath) =>
    (await import("@sma1lboy/rove-client/worktree/worktree-changes.ts")).readWorktreeChanges(worktreePath),
  readBranchSignals: async (worktreePath, recordedBaseRef) =>
    (await import("../review/branch-signals.ts")).readBranchSignals(worktreePath, recordedBaseRef),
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
  listeningPorts: async () => (await import("../tabs/listening-ports.ts")).scanListeningPorts(),
  measureCheckout: async (path) => {
    const { measureCheckout } = await import("@sma1lboy/rove-core/orchestrator/worktree/disk-usage.ts")
    const { execHostForWorktreePath } = await import("@sma1lboy/rove-core/exec/resolve.ts")
    return measureCheckout(execHostForWorktreePath(path), path)
  },
}
