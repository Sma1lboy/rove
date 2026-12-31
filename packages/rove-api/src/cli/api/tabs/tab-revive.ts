import { taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import {
  engineResumeArgv,
  protocolSpec,
  sessionProtocol,
  withPinnedSessionId,
} from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { trustEngineWorktree } from "@sma1lboy/rove-core/engine/core/trust-worktree.ts"
import { HEADLESS_SUBCOMMAND, headlessLivePath, lastHeadless } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { openedConversation } from "@sma1lboy/rove-core/engine/headless/opened.ts"
import { taskSessionId } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { hasEngineInput } from "@sma1lboy/rove-core/engine/screen/screen-input.ts"
import { awaitEngineInput, inputBoxShown } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import { awaitEngineProcess, hostedStartFailure } from "@sma1lboy/rove-core/engine/session/hosted-session-readiness.ts"
import type { HostedSessionRpc } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { enginePresence } from "@sma1lboy/rove-core/engine/session/session-engine-presence.ts"
import { pickUnclaimedSessionId } from "@sma1lboy/rove-core/engine/session/session-identity.ts"
import { RemoteEngineLaunchError, buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { startFailureHint, startFailureText } from "@sma1lboy/rove-core/engine/session/start-failure.ts"
import { realPathOrSelf } from "@sma1lboy/rove-core/lib/node/real-path.ts"
import { taskArchivedError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import {
  type GatewayEndpointEnv,
  fetchHeadlessGatewayEnv,
} from "@sma1lboy/rove-core/state/integrations/provider-gateway.ts"
import { persistedMaxLiveEngines } from "@sma1lboy/rove-core/state/prefs/engine-limit.ts"
import {
  type TabsRpc,
  markCliTabSession,
  patchSeededTab,
  readDaemonTabs,
  seedCanonicalTab,
  whenReopened,
} from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { tabForResume } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import { leftSessions } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { shellIdentityInput } from "@sma1lboy/rove-core/tabs/terminal-tab-spawn.ts"
import type { CommandTab, EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { readPersistedTerminalDefaultColors } from "@sma1lboy/rove-core/theme/terminal-colors.ts"
import type { EngineStartFailure } from "@sma1lboy/rove-core/types/start-failure.ts"
import { DEFAULT_TASK_VENDOR, type VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { exitedByUser } from "@sma1lboy/rove-daemon/daemon/activity/open-turns.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { PtyOpenResult, PtyPeekResult, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { engineExitCodeFromTail, plainTail } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { openAdmittedEngine } from "../add/engine-admission.ts"
import { ApiError, type PromptTarget } from "../verbs/types.ts"
import { ENGINE_START_POLL_MS, ENGINE_START_PROBE_MS } from "./pty-delivery.ts"
import { ensureHostFor, sessionFailed } from "./session-failed.ts"
import { createdFresh } from "./tab-new.ts"
import { tabEngineBase } from "./tab-respawn.ts"

export interface RevivedTab {
  readonly revived: boolean
  readonly alive?: true
  readonly resumed: boolean
  readonly sessionId?: string
}

const RESUME_WATCH_MS = 5_000

const isHeadless = (target: PromptTarget, row: EngineTab): boolean =>
  tabEngineBase(target, row).includes(HEADLESS_SUBCOMMAND)

const NO_OP: RevivedTab = { revived: false, alive: true, resumed: false }

function engineRelaunch(target: PromptTarget, row: EngineTab, worktree: string, gateway?: GatewayEndpointEnv) {
  const base = tabEngineBase(target, row)
  const vendor = row.vendor ?? target.vendor
  const resumeArgv = row.sessionId && row.spawned ? engineResumeArgv(base, vendor, row.sessionId) : null
  const pinned = resumeArgv
    ? null
    : withPinnedSessionId(base, vendor, row.sessionId ? () => row.sessionId as string : undefined)
  trustEngineWorktree(vendor, worktree)
  const launch = buildEngineSessionLaunch({
    task: {
      id: target.id,
      kind: target.kind,
      vendor,
      ...(target.profile && (!row.vendor || row.vendor === target.vendor) ? { profile: target.profile } : {}),
      repo: target.repo,
    },
    worktreePath: worktree,
    shell: resolveSessionShell(),
    argv: resumeArgv ?? pinned?.argv ?? base,
    promptIntent: { kind: "none" },
    tabId: row.id,
    ...(gateway ? { gateway } : {}),
  })
  return { launch, resumed: resumeArgv !== null, sessionId: resumeArgv ? row.sessionId : pinned?.sessionId }
}

export async function withDiscoveredSession(
  client: TabsRpc,
  target: PromptTarget,
  row: EngineTab,
  worktree: string,
): Promise<EngineTab> {
  if (row.sessionId) return tabForResume(row, target.vendor, worktree)
  const vendor = row.vendor ?? target.vendor
  const identity = protocolSpec(vendor).sessionIdentity
  if (!identity?.resumeArgv || identity.pinFlag) return row
  try {
    const reader = protocolEntry(vendor).history
    const { task } = await client.request<{ task: TranscriptOrigin & { connector?: string } }>("task.get", {
      taskId: target.id,
    })
    if (runsBot(task.connector)) return row
    if (reader.matchSession) {
      const sessionId = await taskSessionId(reader, worktree, task, row.id)
      return sessionId && !leftSessions(row).includes(sessionId) ? { ...row, sessionId, spawned: true } : row
    }
    const tasks = await taskRows(client, ["id", "worktreePath"])
    const folder = realPathOrSelf(worktree)
    if (tasks.some((task) => task.id !== target.id && realPathOrSelf(task.worktreePath) === folder)) return row
    const tabs = (await readDaemonTabs(client, target.id))?.tabs ?? []
    const claimed = new Set(
      tabs.flatMap((tab) =>
        tab.kind === "engine" ? [...(tab.sessionId ? [tab.sessionId] : []), ...leftSessions(tab)] : [],
      ),
    )
    const ids = await protocolEntry(vendor).history.listSessionIdsForWorktree(worktree)
    const sessionId = pickUnclaimedSessionId(ids, claimed)
    return sessionId ? { ...row, sessionId, spawned: true } : row
  } catch {
    return row
  }
}

async function openEngineTab(
  client: TabsRpc,
  rpc: HostedSessionRpc,
  target: PromptTarget,
  row: EngineTab,
  worktree: string,
  requireResume?: boolean,
  replace?: PtySessionInfo,
): Promise<RevivedTab> {
  if (requireResume) {
    const { task } = await client.request<{ task: SerializedTask }>("task.get", { taskId: target.id })
    if (task.archived) throw taskArchivedError(target.id)
    if (task.deletion) throw new ApiError("The session is being deleted", "TASK_NOT_FOUND")
    if (replace?.exit && exitedByUser(replace.exit)) throw new ApiError("The session was closed", "TAB_NOT_FOUND")
    if (replace?.alive) {
      const presence = await enginePresence(replace.pid, tabEngineBase(target, row))
      if (presence.kind !== "none") return NO_OP
      const peek = await rpc.request<PtyPeekResult>("pty.peek", { key: replace.key })
      const tail = plainTail(Buffer.from(peek.data, "base64").toString("utf8"), peek.cols)
      const code = engineExitCodeFromTail(tail)
      if (exitedByUser({ code }) || tail.some((line) => line.includes("Engine ended. This tab is a shell")))
        throw new ApiError("The session was closed", "TAB_NOT_FOUND")
    }
  }
  const gateway = await fetchHeadlessGatewayEnv(client)
  const held = await withDiscoveredSession(client, target, row, worktree)
  const { launch, resumed, sessionId } = engineRelaunch(
    target,
    requireResume && held.sessionId ? { ...held, spawned: true } : held,
    worktree,
    gateway,
  )
  if (requireResume && !resumed)
    throw sessionFailed(
      target.id,
      "The original conversation is unavailable",
      "Open the original conversation before sending again",
      { tabId: row.id },
    )
  if (replace) await rpc.request("pty.kill", { key: replace.key, wait: true })
  const before = lastHeadless(headlessLivePath(target.id, row.id))?.pid
  const open = await openAdmittedEngine(
    rpc,
    { key: launch.key, cwd: worktree, command: launch.command, defaultColors: readPersistedTerminalDefaultColors() },
    {
      maxLiveEngines: persistedMaxLiveEngines(),
      taskId: target.id,
      retryArgs: ["api", "tab-revive", "--task-id", target.id, "--tab", row.id],
    },
  )
  if (!createdFresh(open) && open.respawned !== true) return NO_OP
  if (!open.alive) {
    throw sessionFailed(
      target.id,
      `the engine in tab ${row.id} exited as it started`,
      "the session was reopened but nothing stayed running in it — fix the task's launch command (`api update --command`), then retry",
      { session: launch.key },
    )
  }
  if (resumed && sessionId && isHeadless(target, row)) {
    const opened = await openedConversation(target.id, row.id, sessionId, before).catch((err: unknown) => {
      throw sessionFailed(
        target.id,
        err instanceof Error ? err.message : String(err),
        "the conversation is kept; retry in a moment",
        { tabId: row.id, sessionId },
      )
    })
    await markCliTabSession(client, target.id, row.id, opened)
    return { revived: true, resumed: opened === sessionId, sessionId: opened }
  }
  await markCliTabSession(client, target.id, row.id, sessionId ?? null)
  return { revived: true, resumed, ...(sessionId ? { sessionId } : {}) }
}

async function openCommandTab(
  rpc: HostedSessionRpc,
  target: PromptTarget,
  row: CommandTab,
  worktree: string,
): Promise<RevivedTab> {
  const key = `${target.id}::${row.id}`
  const open = await rpc.request<PtyOpenResult>("pty.open", {
    key,
    cwd: worktree,
    command: row.command,
    defaultColors: readPersistedTerminalDefaultColors(),
  })
  if (!createdFresh(open) && open.respawned !== true) return NO_OP
  if (!open.alive) {
    throw sessionFailed(target.id, `the command in tab ${row.id} exited as it started`, "run `get-task` for the tab", {
      session: key,
    })
  }
  if (row.command.length === 1 && !row.purpose) {
    await rpc.request("pty.write", { key, data: shellIdentityInput(target.id, row.id) })
  }
  return { revived: true, resumed: false }
}

async function resumeGaveUp(rpc: HostedSessionRpc, key: string, vendor: VendorId, launchedAt: number) {
  const showsInput = hasEngineInput(sessionProtocol(vendor))
  const deadline = Date.now() + RESUME_WATCH_MS
  for (;;) {
    const { failure } = await hostedStartFailure(rpc, key, vendor, launchedAt)
    if (failure) return { failure }
    const { sessions = [] } = await rpc.request<{ sessions?: PtySessionInfo[] }>("pty.list", {})
    if (!sessions.some((session) => session.key === key && session.alive)) return { closed: true }
    if (Date.now() >= deadline || (showsInput && (await inputBoxShown(rpc, key, vendor)))) return {}
    await new Promise<void>((resolve) => setTimeout(resolve, ENGINE_START_POLL_MS))
  }
}

async function forgetUnbegun(client: TabsRpc, target: PromptTarget, tabId: string, said: string): Promise<boolean> {
  const row = (await readDaemonTabs(client, target.id))?.tabs.find((tab) => tab.id === tabId)
  if (row?.kind !== "engine" || !row.spawned || !row.sessionId) return false
  const { sessionIdentity, history } = protocolEntry(row.vendor ?? target.vendor)
  if (!sessionIdentity?.unknownSession?.test(said)) return false
  if ((await history.readHistory(row.sessionId)).length > 0) return false
  return patchSeededTab(client, target.id, tabId, {}, ["spawned"])
}

export async function reviveTab(
  client: TabsRpc,
  target: PromptTarget,
  tabId: string,
  worktree: string,
  opts: {
    readonly replaceExited?: boolean
    readonly awaitEngine?: boolean
    readonly confirmResume?: boolean
    readonly requireResume?: boolean
    readonly awaitInput?: boolean
    readonly heldBefore?: boolean
    readonly reopening?: true
  } = {},
): Promise<RevivedTab> {
  const waited = !opts.reopening && (await whenReopened(client, target.id, tabId))
  const host = await ensureHostFor(
    target.id,
    "no PTY host to run the tab in — nothing was started; check `rove daemon status`, then retry",
  )
  const key = `${target.id}::${tabId}`
  try {
    const { sessions = [] } = await host.rpc.request<{ sessions?: PtySessionInfo[] }>("pty.list", {})
    const listed = sessions.find((s) => s.key === key)
    const reuse = listed?.alive && (waited || !opts.replaceExited)
    if (reuse && !opts.heldBefore) return NO_OP
    const tabs = (await readDaemonTabs(client, target.id))?.tabs ?? []
    let row = tabs.find((t) => t.id === tabId)
    if (reuse) {
      const vendor = (row?.kind === "engine" && row.vendor) || target.vendor
      await awaitEngineInput(host.rpc, key, vendor, { starting: true, boxOnly: true })
      return NO_OP
    }
    if (opts.requireResume && row?.kind !== "engine") throw new ApiError("The original tab is closed", "TAB_NOT_FOUND")
    if (!row && tabId === "tab-1" && (listed || tabs.length === 0)) row = await seedCanonicalTab(client, target.id)
    if (!row) {
      throw new ApiError(`tab ${tabId} is not a tab of task ${target.id}`, "TAB_NOT_FOUND", {
        taskId: target.id,
        hint: "pick a tab id from `get-task` .tabs[]",
        nextCommandArgs: ["api", "get-task", "--task-id", target.id],
      })
    }
    if (row.kind === "content" || (row.kind === "engine" && row.ptyTask)) {
      const why =
        row.kind === "content" ? "is a preview with no session" : `is a view of task ${row.ptyTask?.id}'s session`
      throw new ApiError(`tab ${tabId} on task ${target.id} ${why}`, "TAB_NOT_REVIVABLE", {
        taskId: target.id,
        tabId,
        hint: "pick a shell or engine tab from `get-task` .tabs[], or revive a view's session under its own task",
        nextCommandArgs: ["api", "get-task", "--task-id", target.id],
      })
    }
    const replace = listed?.restored ? undefined : listed
    if (row.kind !== "engine") {
      if (replace) await host.rpc.request("pty.kill", { key, wait: true })
      return await openCommandTab(host.rpc, target, row, worktree)
    }
    const revived = await openEngineTab(client, host.rpc, target, row, worktree, opts.requireResume, replace)
    const awaitEngine = opts.awaitEngine || opts.awaitInput
    const launchedAt = (listed?.restored && listed.totalBytes) || 0
    const confirm = opts.confirmResume && revived.resumed
    if (awaitEngine || opts.replaceExited || confirm) {
      const vendor = row.vendor ?? target.vendor ?? DEFAULT_TASK_VENDOR
      const up = await awaitEngineProcess(host.rpc, key, tabEngineBase(target, row)[0], {
        timeoutMs: confirm ? RESUME_WATCH_MS : ENGINE_START_PROBE_MS,
        intervalMs: ENGINE_START_POLL_MS,
      })
      const { failure, closed }: { failure?: EngineStartFailure; closed?: boolean } = !up
        ? await hostedStartFailure(host.rpc, key, vendor, launchedAt)
        : confirm
          ? await resumeGaveUp(host.rpc, key, vendor, launchedAt)
          : {}
      if (failure || closed || (up === null && (awaitEngine || confirm))) {
        throw sessionFailed(
          target.id,
          failure ? startFailureText(failure) : `the engine did not start in tab ${tabId}`,
          failure ? startFailureHint(failure) : "check the engine's launch command",
          failure ? { tabId, failure } : { tabId },
        )
      }
      if (up && opts.awaitInput && !(revived.resumed && isHeadless(target, row)))
        await awaitEngineInput(host.rpc, key, up.vendor ?? row.vendor ?? target.vendor, {
          starting: true,
          boxOnly: opts.heldBefore,
          launchedAt,
        })
    }
    return revived
  } catch (error) {
    if (error instanceof ApiError) {
      const unbegun =
        !opts.requireResume && (await forgetUnbegun(client, target, tabId, error.message).catch(() => false))
      if (unbegun) return await reviveTab(client, target, tabId, worktree, { ...opts, replaceExited: true })
      throw error
    }
    if (error instanceof RemoteEngineLaunchError) {
      throw new ApiError(error.message, error.code, {
        taskId: target.id,
        hint: "an SSH-backed project's engine cannot be launched from this machine; open the task on the machine that holds it",
      })
    }
    throw sessionFailed(
      target.id,
      `reviving tab ${tabId} failed for ${target.id}: ${error instanceof Error ? error.message : String(error)}`,
      "the PTY host or the daemon refused the open — check `rove daemon status`, then retry",
    )
  } finally {
    await host.rpc.request("pty.detach", { key }).catch(() => {})
    host.close()
  }
}
