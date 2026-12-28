import {
  engineLaunchArgv,
  engineResumeArgv,
  sessionProtocol,
  withPinnedSessionId,
} from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { launchReposOf, trustExtraRepos } from "@sma1lboy/rove-core/engine/core/multi-repo-launch.ts"
import { supportsStructuredHistory } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { trustEngineWorktree } from "@sma1lboy/rove-core/engine/core/trust-worktree.ts"
import { handOver } from "@sma1lboy/rove-core/engine/headless/hand-over.ts"
import { headlessLivePath, readHeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { hearsFromItsHook } from "@sma1lboy/rove-core/engine/hooks/doc-note.ts"
import { hasEngineInput } from "@sma1lboy/rove-core/engine/screen/screen-input.ts"
import { foregroundEngine } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { highlightedOption } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import {
  awaitEngineProcess,
  deliverToHostedKey,
  ensureHostedEngine,
  ensureHostedSessionHost,
  findHostedEngineKey,
  hostedStartFailure,
  hostedTaskKeys,
  killHostedSessions,
  listHostedSessions,
  openHostedSessionHost,
  pastePromptWhenEngineUp,
} from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { enginePresence } from "@sma1lboy/rove-core/engine/session/session-engine-presence.ts"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { startedWithoutPrompts } from "@sma1lboy/rove-core/engine/session/skips-prompts.ts"
import { TaskDeletingError } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import {
  type GatewayEndpointEnv,
  fetchHeadlessGatewayEnv,
} from "@sma1lboy/rove-core/state/integrations/provider-gateway.ts"
import type { PromptDeliveryIntent } from "@sma1lboy/rove-core/state/repos/repo-init.ts"
import {
  applyTabOps,
  markCliTabSession,
  publishCliTabSnapshot,
  readDaemonTabs,
} from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { tabForResume } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import { DEFAULT_TASK_VENDOR, type VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import type { AutomationEnvPolicy } from "@sma1lboy/rove-daemon/daemon/automations/automation-env.ts"
import {
  type SerializedTask,
  engineGone,
  mayHaveLanded,
  refusedAtDraft,
  refusedAtMenu,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { type PtyScope, type TeardownScope, hostedKeyFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import type { TaskRepoView } from "@sma1lboy/rove-daemon/task-tree.ts"

async function getTask(link: DaemonRpcClient, taskId: string): Promise<SerializedTask> {
  const { task } = await link.request<{ task: SerializedTask }>("task.get", {
    taskId,
  })
  return task
}

async function ensureTaskWorktree(link: DaemonRpcClient, taskId: string) {
  const task = await getTask(link, taskId)
  if (task.deletion) throw new TaskDeletingError(taskId)
  const hasExtras = Boolean(task.extraRepos?.length)
  if (task.worktreePath && !hasExtras) {
    const repos = task.sharesWorkspaceOf ? await launchReposOf(link, taskId) : undefined
    return { task, worktreePath: taskCwd(task), repos }
  }
  const { worktreePath } = await link.request<{ worktreePath: string | null }>("task.ensureWorktree", { taskId })
  if (!worktreePath) throw new Error(`task ${taskId} has no worktree`)
  return {
    task,
    worktreePath: taskCwd({ worktreePath, cwdSubpath: task.cwdSubpath }),
    repos: hasExtras || task.sharesWorkspaceOf ? await launchReposOf(link, taskId) : undefined,
  }
}

export async function ensureTaskSessionAdapter(link: DaemonRpcClient, taskId: string) {
  const { task, worktreePath, repos } = await ensureTaskWorktree(link, taskId)
  const gateway = await fetchHeadlessGatewayEnv(link)
  const launch = taskEngineLaunch(task, worktreePath, { kind: "repo-init" }, repos, undefined, gateway)
  const host = await ensureHostedSessionHost()
  try {
    const opened = await ensureHostedEngine(host.rpc, worktreePath, launch)
    if (!opened.alive) throw new Error(`failed to start hosted engine session for ${taskId}`)
    if (launch.firstMessage) {
      const engineBin = engineLaunchArgv({
        command: task.command,
        vendor: task.vendor,
        effort: task.modelEffort,
        model: task.model,
      })[0]
      await pastePromptWhenEngineUp(host.rpc, launch.key, engineBin, launch.firstMessage, {
        vendor: task.vendor,
        launchedAt: (opened.respawned && opened.offset) || 0,
        initMarkerPath: launch.initMarkerPath,
        initTimeoutMs: launch.initTimeoutMs,
      }).catch(() => false)
    }
  } finally {
    host.close()
  }
  return { session: launch.key, worktreePath }
}

export async function startTaskSessionWithPromptAdapter(
  link: DaemonRpcClient,
  taskId: string,
  prompt: string,
  options: {
    readonly newConversation?: boolean
    readonly resumedPrompt?: string
    readonly envPolicy?: AutomationEnvPolicy
  } = {},
): Promise<{ started: boolean; error?: string; resumed?: boolean; atMenu?: true }> {
  const { task, worktreePath, repos } = await ensureTaskWorktree(link, taskId)
  await link.request("task.observeLanguage", { taskId, text: prompt }).catch(() => {})
  const base = engineLaunchArgv({
    command: task.command,
    vendor: task.vendor,
    effort: task.modelEffort,
    model: task.model,
  })
  const row = (await readDaemonTabs(link, taskId).catch(() => undefined))?.tabs.find((tab) => tab.id === "tab-1")
  if (options.newConversation && task.routine && row?.kind === "engine") {
    await applyTabOps(link, taskId, [
      { op: "patch", id: "tab-1", unset: ["sessionId", "vendor", "engineCommand", "liveVendor", "forkFrom"] },
    ])
  }
  const held =
    row?.kind === "engine" && row.spawned && !options.newConversation
      ? (await tabForResume(row, task.vendor, worktreePath)).sessionId
      : null
  const resumeArgv = held ? engineResumeArgv(base, task.vendor, held) : null
  const gateway = await fetchHeadlessGatewayEnv(link)
  const envPolicy = options.envPolicy ?? (task.routine ? {} : undefined)
  const host = await ensureHostedSessionHost()
  try {
    const start = async (
      argv: readonly string[],
      text: string,
    ): Promise<{ started: boolean; error?: string; atMenu?: true; key: string }> => {
      const launch = taskEngineLaunch(
        task,
        worktreePath,
        { kind: "new-task", prompt: text },
        repos,
        argv,
        gateway,
        envPolicy,
      )
      const opened = await ensureHostedEngine(host.rpc, worktreePath, launch)
      if (!opened.alive) return { started: false, error: "hosted session did not open", key: launch.key }
      const launchedAt = (opened.respawned && opened.offset) || 0
      const { initMarkerPath, initTimeoutMs } = launch
      const wait = { vendor: task.vendor, launchedAt, initMarkerPath, initTimeoutMs }
      const reattached = opened.created === false && opened.respawned !== true
      const paste = launch.firstMessage ?? (reattached ? text : undefined)
      let up: object | null
      try {
        up = paste
          ? await pastePromptWhenEngineUp(host.rpc, launch.key, base[0], paste, wait)
          : await awaitEngineProcess(host.rpc, launch.key, base[0], wait)
      } catch (err) {
        if (!refusedAtMenu(err)) throw err
        return { started: false, error: (err as Error).message, atMenu: true, key: launch.key }
      }
      if (up !== null) return { started: true, key: launch.key }
      if (reattached) {
        const error = "NOT_DELIVERED: tab-1 was already open and the prompt could not be pasted into its engine"
        return { started: false, error, key: launch.key }
      }
      return {
        started: false,
        error: await startFailureReason(host.rpc, launch.key, task.vendor ?? DEFAULT_TASK_VENDOR, launchedAt),
        key: launch.key,
      }
    }
    if (resumeArgv) {
      const resumed = await start(resumeArgv, options.resumedPrompt ?? prompt)
      if (resumed.started) {
        if (held && row?.kind === "engine" && row.sessionId !== held)
          await markCliTabSession(link, taskId, row.id, held)
        return { started: true, resumed: true }
      }
      if (resumed.atMenu) return { started: false, error: resumed.error, atMenu: true }
      const left = (await listHostedSessions(host.rpc)).find((s) => s.key === resumed.key && s.alive)
      if ((await enginePresence(left?.pid, base)).kind === "unknown") {
        const error = "NOT_DELIVERED: Rove could not tell whether the engine in tab-1 is running, so it was left open"
        return { started: false, error }
      }
      await killHostedSessions(host.rpc, [resumed.key], { wait: true })
    }
    const pinned = withPinnedSessionId(base, task.vendor)
    const { key: _key, ...fresh } = await start(pinned.argv, prompt)
    if (fresh.started || fresh.atMenu) {
      await publishCliTabSnapshot(link, taskId, pinned.sessionId)
      await markCliTabSession(link, taskId, "tab-1", pinned.sessionId)
    }
    return fresh
  } finally {
    host.close()
  }
}

async function startFailureReason(
  rpc: Parameters<typeof hostedStartFailure>[0],
  key: string,
  vendor: VendorId,
  launchedAt: number,
): Promise<string> {
  const { reason, failure } = await hostedStartFailure(rpc, key, vendor, launchedAt)
  if (failure && reason) return reason
  const base = "engine process never started"
  return reason ? `${base}; last session output: ${reason}` : base
}

function taskEngineLaunch(
  task: SerializedTask,
  worktreePath: string,
  promptIntent: PromptDeliveryIntent,
  repos: readonly TaskRepoView[] | undefined,
  argv: readonly string[] = engineLaunchArgv({
    command: task.command,
    vendor: task.vendor,
    effort: task.modelEffort,
    model: task.model,
  }),
  gateway?: GatewayEndpointEnv,
  envPolicy?: AutomationEnvPolicy,
) {
  trustEngineWorktree(task.vendor, worktreePath)
  trustExtraRepos(task.vendor, repos)
  return buildEngineSessionLaunch({
    task: {
      id: task.id,
      kind: task.kind,
      vendor: task.vendor,
      ...(task.profile ? { profile: task.profile } : {}),
      repo: task.repo,
      repos,
    },
    worktreePath,
    shell: resolveSessionShell(),
    argv,
    promptIntent,
    ...(gateway ? { gateway } : {}),
    ...(envPolicy ? { envPolicy } : {}),
  })
}

export async function deliverPromptToLiveEngineAdapter(
  task: {
    readonly id: string
    readonly vendor?: VendorId
    readonly command?: string
    readonly worktreePath: string
    readonly scope?: PtyScope
  },
  prompt: string,
): Promise<boolean> {
  const host = await openHostedSessionHost()
  if (!host) return false
  try {
    const sessions = await listHostedSessions(host.rpc)
    const engineArgv = engineLaunchArgv({
      command: task.command,
      vendor: task.vendor,
    })
    const key = findHostedEngineKey(sessions, task.id, engineArgv[0], task.scope)
    if (!key) return false
    const presence = await enginePresence(sessions.find((s) => s.key === key)?.pid, engineArgv)
    if (presence.kind !== "engine") return false
    return (
      (await deliverToHostedKey(host.rpc, key, prompt, {
        vendor: presence.vendor ?? task.vendor,
        engineBin: engineArgv,
      })) !== null
    )
  } catch (err) {
    if (refusedAtMenu(err)) throw err
    return false
  } finally {
    host.close()
  }
}

function menuNeeds(err: unknown): { needs?: string } {
  const needs = (err as { data?: { needs?: unknown } }).data?.needs
  return typeof needs === "string" && needs ? { needs } : {}
}

function tabIdFromHostedKey(key: string): string {
  return key.split("::")[1] ?? "tab-1"
}

export async function deliverPromptToLiveEngineDetailedAdapter(
  task: {
    readonly standing?: boolean
    readonly id: string
    readonly vendor?: VendorId
    readonly command?: string
    readonly worktreePath: string
    readonly scope?: PtyScope
  },
  prompt: string,
): Promise<
  | { outcome: "wrong-engine" }
  | { outcome: "delivered"; tabId: string }
  | { outcome: "no-session" }
  | { outcome: "awaiting-permission"; error?: string }
  | { outcome: "no-engine"; tabId: string }
> {
  const host = await openHostedSessionHost()
  if (!host) return { outcome: "no-session" }
  let tabId = "tab-1"
  try {
    const sessions = await listHostedSessions(host.rpc)
    const engineArgv = engineLaunchArgv({
      command: task.command,
      vendor: task.vendor,
    })
    const key = task.standing
      ? hostedKeyFor(task.id, "tab-1", task.scope)
      : findHostedEngineKey(sessions, task.id, engineArgv[0], task.scope)
    if (!key) return { outcome: "no-session" }
    tabId = tabIdFromHostedKey(key)
    const presence = await enginePresence(sessions.find((s) => s.key === key)?.pid, engineArgv)
    if (
      task.standing &&
      presence.kind === "engine" &&
      presence.vendor &&
      task.vendor &&
      sessionProtocol(presence.vendor) !== sessionProtocol(task.vendor)
    )
      return { outcome: "wrong-engine" }
    if (presence.kind !== "engine") {
      return { outcome: "no-engine", tabId }
    }
    const delivered = await deliverToHostedKey(host.rpc, key, prompt, {
      vendor: presence.vendor ?? task.vendor,
      engineBin: engineArgv,
    })
    return delivered === null ? { outcome: "no-session" } : { outcome: "delivered", tabId }
  } catch (err) {
    if (mayHaveLanded(err)) throw err
    if (refusedAtMenu(err)) return { outcome: "awaiting-permission", error: (err as Error).message }
    if (engineGone(err)) return { outcome: "no-engine", tabId }
    return { outcome: "no-session" }
  } finally {
    host.close()
  }
}

export const takesParticipantsAdapter = (vendor: VendorId | undefined): boolean =>
  hasEngineInput(sessionProtocol(vendor)) && supportsStructuredHistory(sessionProtocol(vendor) as VendorId)

export async function skipsPromptsAdapter(taskId: string, tabId: string, scope?: PtyScope): Promise<boolean> {
  const host = await openHostedSessionHost()
  if (!host) return false
  try {
    const key = hostedKeyFor(taskId, tabId, scope)
    const pid = (await listHostedSessions(host.rpc)).find((one) => one.alive && one.key === key)?.pid
    const engine = pid ? await foregroundEngine(pid) : null
    return engine !== null && startedWithoutPrompts(engine)
  } finally {
    host.close()
  }
}

export const wantsDocNoteAdapter = (target: { taskId: string; tabId: string; engine?: string }): boolean =>
  !hearsFromItsHook({
    engine: target.engine,
    headless: readHeadlessLive(headlessLivePath(target.taskId, target.tabId)) !== null,
  })

export async function deliverPromptToLiveEngineTabDetailedAdapter(
  target: {
    readonly id: string
    readonly tabId: string
    readonly vendor?: VendorId
    readonly command?: string
    readonly worktreePath: string
    readonly scope?: PtyScope
    readonly once?: string
    readonly guarded?: boolean
    readonly hold?: () => "busy" | "awaiting-permission" | null
  },
  prompt: string,
): Promise<
  | { outcome: "delivered"; tabId: string }
  | { outcome: "no-session" | "busy" | "draft" }
  | { outcome: "awaiting-permission"; error?: string; needs?: string }
  | { outcome: "no-engine"; tabId: string }
> {
  if (target.once !== undefined) {
    const live = readHeadlessLive(headlessLivePath(target.id, target.tabId))
    if (live?.ask) return { outcome: "awaiting-permission", needs: live.ask.title }
    if (live?.working) return { outcome: "busy" }
    if (live?.took) {
      const hold = target.hold?.()
      if (hold) return { outcome: hold }
      const outcome = await handOver(target.id, target.tabId, { id: target.once, text: prompt, ask: "" })
      if (outcome === "unknown") throw new Error("the session did not say whether it took this message")
      return outcome === "taken" ? { outcome: "delivered", tabId: target.tabId } : { outcome: "awaiting-permission" }
    }
  }
  const host = await openHostedSessionHost()
  if (!host) return { outcome: "no-session" }
  try {
    const key = hostedKeyFor(target.id, target.tabId, target.scope)
    if (!key) return { outcome: "no-session" }
    let sessions: Awaited<ReturnType<typeof listHostedSessions>>
    try {
      sessions = await listHostedSessions(host.rpc)
    } catch {
      return { outcome: "no-session" }
    }
    const session = sessions.find((candidate) => candidate.alive && candidate.key === key)
    if (!session) return { outcome: "no-session" }
    const engineArgv = engineLaunchArgv({
      command: target.command,
      vendor: target.vendor,
    })
    const presence = await enginePresence(session.pid, engineArgv)
    if (presence.kind !== "engine") return { outcome: "no-engine", tabId: target.tabId }
    const vendor = presence.vendor ?? target.vendor
    const hold = target.hold?.()
    if (hold === "busy") return { outcome: hold }
    if (hold === "awaiting-permission") {
      const needs = await highlightedOption(host.rpc, key, vendor).catch(() => undefined)
      return { outcome: hold, needs }
    }
    const delivered = await deliverToHostedKey(host.rpc, key, prompt, {
      vendor,
      engineBin: engineArgv,
      guarded: target.guarded && (!target.hold || hasEngineInput(sessionProtocol(vendor))),
    })
    return delivered === null ? { outcome: "no-session" } : { outcome: "delivered", tabId: target.tabId }
  } catch (err) {
    if (refusedAtDraft(err)) return { outcome: "draft" }
    if (refusedAtMenu(err)) return { outcome: "awaiting-permission", error: (err as Error).message, ...menuNeeds(err) }
    if (engineGone(err)) return { outcome: "no-engine", tabId: target.tabId }
    throw err
  } finally {
    host.close()
  }
}

export async function tearDownTaskSessionAdapter(taskId: string, scope?: TeardownScope): Promise<void> {
  const host = await openHostedSessionHost()
  if (!host) return
  try {
    const keys = hostedTaskKeys(await listHostedSessions(host.rpc), taskId, scope)
    await killHostedSessions(host.rpc, keys, { wait: true })
  } catch {
  } finally {
    host.close()
  }
}

export async function stopTaskEngineTabAdapter(taskId: string, tabId: string, scope?: PtyScope): Promise<void> {
  const host = await openHostedSessionHost()
  if (!host) return
  try {
    const key = hostedKeyFor(taskId, tabId, scope)
    if (key) await killHostedSessions(host.rpc, [key], { wait: true })
  } finally {
    host.close()
  }
}
