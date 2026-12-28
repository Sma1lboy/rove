import type { PsSnapshot } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import {
  type HostedSessionRpc,
  type PromptWriteOutcome,
  awaitEngineProcess,
  deliverToHostedKey,
  ensureHostedSessionHost,
  findHostedEngineKey,
  hostedStartFailure,
  hostedTaskKeys,
  isHostedTaskKey,
  killHostedSessions,
  listHostedSessions,
  listHostedSessionsOrNull,
  openHostedSessionHost,
  pastePromptWhenEngineUp,
} from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import {
  engineNotUpMessage,
  enginePresence,
  noEngineMessage,
} from "@sma1lboy/rove-core/engine/session/session-engine-presence.ts"
import {
  type EngineSessionLaunch,
  initMarkerSaysFinished,
  repoInitRunning,
} from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { startFailureText } from "@sma1lboy/rove-core/engine/session/start-failure.ts"
import { worktreeInitMarkerPath } from "@sma1lboy/rove-core/env.ts"
import { readPersistedTerminalDefaultColors } from "@sma1lboy/rove-core/theme/terminal-colors.ts"
import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { PtyScope } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { openAdmittedEngine } from "../add/engine-admission.ts"
import { ApiError, type DeliveredPrompt } from "../verbs/types.ts"
import { restoredTabsOf } from "./tab-respawn.ts"

export type PtyHostRpc = HostedSessionRpc

export const isTaskKey = isHostedTaskKey

export const findEngineKey = findHostedEngineKey

export const taskKeys = hostedTaskKeys

export const openPtyHost = openHostedSessionHost

export const ensurePtyHost = ensureHostedSessionHost

export const listSessions = listHostedSessions
export const listSessionsOrNull = listHostedSessionsOrNull

export const deliverToKey = deliverToHostedKey

export const ENGINE_START_PROBE_MS = 3_000
export const ENGINE_START_POLL_MS = 150
export const ENGINE_NOT_OBSERVED_REASON = `no engine process appeared in the session within ${ENGINE_START_PROBE_MS}ms`

export function outcomeFields(outcome: PromptWriteOutcome | null): {
  engineReady: boolean
  delivered: boolean
  bytes?: number
  promptEcho?: "confirmed" | "unconfirmed"
} {
  if (!outcome) return { engineReady: false, delivered: false }
  return {
    engineReady: outcome.ready,
    delivered: true,
    bytes: outcome.bytes,
    promptEcho: outcome.confirmed ? "confirmed" : "unconfirmed",
  }
}

export function engineProbeFailedError(subject: string): ApiError {
  return new ApiError(
    `could not read the process table, so ${subject} could not be checked for a live engine`,
    "ENGINE_PROBE_FAILED",
    {
      hint: "the `ps` probe failed or timed out; retry, or check the machine's process table",
      nextCommandArgs: ["api", "pty-list"],
    },
  )
}

export async function deliverOnceStarted(
  rpc: PtyHostRpc,
  { key, launchRunning }: PtySessionInfo,
  engineBin: string | undefined,
  cwd: string,
  prompt: string,
  opts: { readonly snapshot?: PsSnapshot; readonly vendor?: VendorId } = {},
): Promise<DeliveredPrompt | null> {
  const init = repoInitRunning(cwd)
  if (!init && !launchRunning) return null
  const outcome = await pastePromptWhenEngineUp(rpc, key, engineBin, prompt, {
    ...(init ? { initMarkerPath: worktreeInitMarkerPath(cwd) } : { whileLaunching: true }),
    ...opts,
  })
  if (outcome) return { session: key, pane: key, started: false, ...outcomeFields(outcome) }
  if (!init) {
    const session = (await listSessions(rpc)).find((row) => row.key === key)
    if (!session?.alive || !session.launchRunning) return null
    const [taskId, tabId] = key.split("::")
    throw new ApiError(engineNotUpMessage(`${tabId} of task ${taskId}`), "ENGINE_NOT_RUNNING", {
      taskId,
      tabId,
      hint: "look at the session's terminal; if the engine is starting, send the same prompt again",
      nextCommandArgs: ["api", "read-output", "--task-id", taskId, "--tab", tabId, "--source", "terminal"],
    })
  }
  throw new ApiError(
    `${key} is still starting: its repo init script has not handed over to the engine yet — nothing was sent`,
    "ENGINE_NOT_RUNNING",
    { hint: "the engine has not exited; send the same prompt again in a minute" },
  )
}

async function deliverToExistingEngine(
  rpc: PtyHostRpc,
  target: { readonly id: string; readonly engineBin?: string; readonly vendor?: VendorId },
  existingKey: string,
  sessions: readonly PtySessionInfo[],
  cwd: string,
  prompt: string,
  snapshot?: PsSnapshot,
): Promise<DeliveredPrompt> {
  const session = sessions.find((s) => s.key === existingKey)
  const presence = await enginePresence(session?.pid, target.engineBin, snapshot)
  if (presence.kind === "unknown") {
    throw engineProbeFailedError(`task ${target.id}'s engine tab (${existingKey})`)
  }
  if (presence.kind !== "engine") {
    const waited =
      session &&
      (await deliverOnceStarted(rpc, session, target.engineBin, cwd, prompt, { snapshot, vendor: target.vendor }))
    if (waited) return waited
    const { failure } = await hostedStartFailure(rpc, existingKey, target.vendor ?? DEFAULT_TASK_VENDOR)
    throw new ApiError(
      failure ? startFailureText(failure) : noEngineMessage(`${existingKey.split("::")[1]} of task ${target.id}`),
      "ENGINE_NOT_RUNNING",
      {
        ...(failure ? { taskId: target.id, tabId: existingKey.split("::")[1], failure } : {}),
        hint: "start a new conversation for this prompt with `add --no-worktree`",
        nextCommandArgs: ["api", "add", "--parent", target.id, "--no-worktree", "--prompt", prompt],
      },
    )
  }
  const outcome = await deliverToKey(rpc, existingKey, prompt, {
    vendor: presence.vendor ?? target.vendor,
    engineBin: target.engineBin,
    snapshot,
  })
  return { session: existingKey, pane: existingKey, started: false, ...outcomeFields(outcome) }
}

async function awaitFreshLaunchOutcome(
  rpc: PtyHostRpc,
  target: { readonly engineBin?: string; readonly vendor?: VendorId },
  launch: EngineSessionLaunch,
  open: Awaited<ReturnType<typeof openAdmittedEngine>>,
  prompt: string,
  disclose: { readonly frozenTabs?: ReturnType<typeof restoredTabsOf> },
  launchedAt: number,
  snapshot?: PsSnapshot,
): Promise<DeliveredPrompt> {
  const started = open.created !== false || open.respawned === true
  if (!open.alive) {
    return {
      session: launch.key,
      pane: launch.key,
      started,
      engineReady: false,
      delivered: false,
      ...disclose,
    }
  }
  if (launch.firstMessage) {
    const outcome = await pastePromptWhenEngineUp(rpc, launch.key, target.engineBin, launch.firstMessage, {
      vendor: target.vendor,
      launchedAt,
      initMarkerPath: launch.initMarkerPath,
      initTimeoutMs: launch.initTimeoutMs,
      snapshot,
    })
    const { failure } = outcome
      ? {}
      : await hostedStartFailure(rpc, launch.key, target.vendor ?? DEFAULT_TASK_VENDOR, launchedAt)
    return {
      session: launch.key,
      pane: launch.key,
      started,
      ...outcomeFields(outcome),
      ...(failure ? { failure, reason: startFailureText(failure) } : {}),
      ...disclose,
    }
  }
  if (open.created === false && open.respawned !== true) {
    const outcome = await pastePromptWhenEngineUp(rpc, launch.key, target.engineBin, prompt, {
      vendor: target.vendor,
      snapshot,
    })
    return { session: launch.key, pane: launch.key, started, ...outcomeFields(outcome), ...disclose }
  }
  const pendingInit: DeliveredPrompt = {
    session: launch.key,
    pane: launch.key,
    started,
    engineReady: false,
    delivered: true,
    reason: "repo init script is still running; the engine has not started yet",
    ...disclose,
  }
  if (launch.initMarkerPath && !initMarkerSaysFinished(launch.initMarkerPath)) return pendingInit
  const enginePid = await awaitEngineProcess(rpc, launch.key, target.engineBin, {
    timeoutMs: ENGINE_START_PROBE_MS,
    intervalMs: ENGINE_START_POLL_MS,
    snapshot,
  })
  if (enginePid === null) {
    if (
      launch.initMarkerPath &&
      !initMarkerSaysFinished(launch.initMarkerPath) &&
      (await listSessions(rpc)).some((session) => session.key === launch.key && session.alive) &&
      !initMarkerSaysFinished(launch.initMarkerPath)
    ) {
      return pendingInit
    }
    return {
      session: launch.key,
      pane: launch.key,
      started,
      engineReady: false,
      delivered: false,
      reason: ENGINE_NOT_OBSERVED_REASON,
      ...(await hostedStartFailure(rpc, launch.key, target.vendor ?? DEFAULT_TASK_VENDOR, launchedAt)),
      ...disclose,
    }
  }
  return {
    session: launch.key,
    pane: launch.key,
    started,
    engineReady: true,
    delivered: true,
    ...disclose,
  }
}

export async function deliverHostedPrompt(
  rpc: PtyHostRpc,
  target: {
    readonly id: string
    readonly vendor?: VendorId
    readonly engineBin?: string
    readonly scope?: PtyScope
    readonly firstConversation?: boolean
  },
  cwd: string,
  prompt: string,
  launch: EngineSessionLaunch,
  opts?: {
    readonly snapshot?: PsSnapshot
    readonly maxLiveEngines?: number
    readonly retryArgs?: readonly string[]
  },
): Promise<DeliveredPrompt> {
  const { sessions = [] } = await rpc.request<{ sessions?: PtySessionInfo[] }>("pty.list", {})
  const existingKey = findEngineKey(sessions, target.id, target.engineBin, target.scope)
  if (existingKey) return deliverToExistingEngine(rpc, target, existingKey, sessions, cwd, prompt, opts?.snapshot)

  const aliveTabs = sessions.filter((s) => s.alive && isTaskKey(s.key, target.id)).map((s) => s.key)
  if (aliveTabs.length > 0 && !target.firstConversation) {
    throw new ApiError(
      `task ${target.id} has live tabs (${aliveTabs.join(", ")}) but none resolves as its engine tab — refusing to spawn a new engine`,
      "NO_ENGINE_TAB",
      {
        hint: "address a live engine tab explicitly with --tab <tab-N> (see pty-list), or start another conversation with `add --no-worktree`",
        nextCommandArgs: ["api", "pty-list"],
      },
    )
  }

  const frozen = restoredTabsOf(sessions, target.id, launch.key)
  const disclose = frozen.length > 0 ? { frozenTabs: frozen } : {}
  const launchedAt = sessions.find((session) => session.key === launch.key && session.restored)?.totalBytes ?? 0
  const staleCanonical = sessions.find((session) => session.key === launch.key && !session.alive)
  if (staleCanonical && staleCanonical.restored !== true) await rpc.request("pty.kill", { key: launch.key })

  const open = await openAdmittedEngine(
    rpc,
    {
      key: launch.key,
      cwd,
      command: launch.command,
      defaultColors: readPersistedTerminalDefaultColors(),
    },
    {
      maxLiveEngines: opts?.maxLiveEngines,
      snapshot: opts?.snapshot,
      taskId: target.id,
      retryArgs: opts?.retryArgs ?? ["api", "send", "--task-id", target.id, "--plain", "--prompt", prompt],
    },
  )
  try {
    return await awaitFreshLaunchOutcome(rpc, target, launch, open, prompt, disclose, launchedAt, opts?.snapshot)
  } finally {
    await rpc.request("pty.detach", { key: launch.key }).catch(() => {})
  }
}

export const killTaskSessions = killHostedSessions
