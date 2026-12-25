import type { PsSnapshot } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { awaitEngineInput } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import { awaitEngineProcess, hostedStartFailure } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { enginePresence, noEngineMessage } from "@sma1lboy/rove-core/engine/session/session-engine-presence.ts"
import type { EngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { startFailureText } from "@sma1lboy/rove-core/engine/session/start-failure.ts"
import { readPersistedTerminalDefaultColors } from "@sma1lboy/rove-core/theme/terminal-colors.ts"
import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { openAdmittedEngine } from "../add/engine-admission.ts"
import { ApiError, type DeliveredPrompt } from "../verbs/types.ts"
import {
  ENGINE_NOT_OBSERVED_REASON,
  ENGINE_START_POLL_MS,
  ENGINE_START_PROBE_MS,
  type PtyHostRpc,
  deliverOnceStarted,
  deliverToKey,
  engineProbeFailedError,
  outcomeFields,
} from "./pty-delivery.ts"

export async function deliverToExactTab(
  rpc: PtyHostRpc,
  taskId: string,
  tabId: string,
  cwd: string,
  prompt: string,
  opts?: {
    readonly maxLiveEngines?: number
    readonly engineBin?: string
    readonly vendor?: () => Promise<VendorId | undefined>
    readonly snapshot?: PsSnapshot
    readonly respawn?: () => EngineSessionLaunch | null | Promise<EngineSessionLaunch | null>
    readonly respawnOnlyEvicted?: boolean
  },
): Promise<DeliveredPrompt> {
  const key = `${taskId}::${tabId}`
  const tabVendor = async () => (await opts?.vendor?.()) ?? DEFAULT_TASK_VENDOR
  const { sessions = [] } = await rpc.request<{ sessions?: PtySessionInfo[] }>("pty.list", {})
  const session = sessions.find((s) => s.key === key)
  if (!session?.alive) {
    if (session?.restored === true) {
      if (!opts?.respawn || (opts.respawnOnlyEvicted && session.evicted !== true)) {
        throw restoredTabError(taskId, tabId, prompt)
      }
      const launch = await opts.respawn()
      const open = await openAdmittedEngine(
        rpc,
        {
          key,
          cwd,
          ...(launch ? { command: launch.command } : {}),
          defaultColors: readPersistedTerminalDefaultColors(),
        },
        {
          maxLiveEngines: opts.maxLiveEngines,
          snapshot: opts.snapshot,
          taskId,
          retryArgs: ["api", "send", "--task-id", taskId, "--tab", tabId, "--respawn", "--plain", "--prompt", prompt],
        },
      )
      if (open.respawned !== true && open.alive !== true) {
        throw new ApiError(`tab ${tabId} on task ${taskId} could not be respawned`, "SESSION_FAILED", {
          taskId,
          tabId,
          hint: "the frozen record is still on disk; open the task in the TUI to see the session's own output",
          nextCommandArgs: ["api", "read-output", "--task-id", taskId, "--tab", tabId, "--source", "terminal"],
        })
      }
      const enginePid = await awaitEngineProcess(rpc, key, opts.engineBin, {
        timeoutMs: ENGINE_START_PROBE_MS,
        intervalMs: ENGINE_START_POLL_MS,
        snapshot: opts.snapshot,
      })
      if (enginePid === null) {
        return {
          session: key,
          pane: key,
          started: false,
          respawned: true,
          engineReady: false,
          delivered: false,
          reason: ENGINE_NOT_OBSERVED_REASON,
          ...(await hostedStartFailure(rpc, key, await tabVendor(), session.totalBytes ?? 0)),
        }
      }
      const vendor = enginePid.vendor ?? (await tabVendor())
      const engineUp = async () => (await enginePresence(enginePid.pid, opts.engineBin, opts.snapshot)).kind !== "none"
      await awaitEngineInput(rpc, key, vendor, { starting: true, engineUp, launchedAt: session.totalBytes })
      if (!(await engineUp())) {
        throw new ApiError(
          `the engine in tab ${tabId} on task ${taskId} exited; nothing was sent`,
          "ENGINE_NOT_RUNNING",
          {
            taskId,
            tabId,
            ...(await hostedStartFailure(rpc, key, vendor, session.totalBytes ?? 0)),
          },
        )
      }
      return await deliverRespawned(rpc, key, prompt, { vendor, engineBin: opts.engineBin, snapshot: opts.snapshot })
    }
    throw new ApiError(
      `tab ${tabId} has no live session on task ${taskId} — see \`rove api pty-list\` for alive tabs`,
      "TAB_NOT_FOUND",
    )
  }
  const presence = await enginePresence(session.pid, opts?.engineBin, opts?.snapshot)
  if (presence.kind === "unknown") {
    throw engineProbeFailedError(`tab ${tabId} on task ${taskId}`)
  }
  if (presence.kind !== "engine") {
    const waited = await deliverOnceStarted(rpc, session, opts?.engineBin, cwd, prompt, {
      snapshot: opts?.snapshot,
      vendor: await opts?.vendor?.(),
    })
    if (waited) return waited
    const { failure } = await hostedStartFailure(rpc, key, await tabVendor())
    throw new ApiError(
      failure ? startFailureText(failure) : noEngineMessage(`${tabId} of task ${taskId}`),
      "ENGINE_NOT_RUNNING",
      {
        ...(failure ? { taskId, tabId, failure } : {}),
        hint: "start a new conversation for this prompt with `add --no-worktree`, or pick an engine tab from pty-list",
        nextCommandArgs: ["api", "pty-list"],
      },
    )
  }
  const outcome = await deliverToKey(rpc, key, prompt, {
    vendor: presence.vendor ?? (await opts?.vendor?.()),
    engineBin: opts?.engineBin,
    snapshot: opts?.snapshot,
  })
  return { session: key, pane: key, started: false, ...outcomeFields(outcome) }
}

async function deliverRespawned(
  rpc: PtyHostRpc,
  key: string,
  prompt: string,
  opts: Parameters<typeof deliverToKey>[3],
): Promise<DeliveredPrompt> {
  const outcome = await deliverToKey(rpc, key, prompt, opts)
  return { session: key, pane: key, started: false, respawned: true, ...outcomeFields(outcome) }
}

function restoredTabError(taskId: string, tabId: string, prompt: string): ApiError {
  return new ApiError(
    `tab ${tabId} on task ${taskId} is a freeze-restored session — its pty host restarted, so the tab exists with its scrollback but nothing is running in it`,
    "TAB_RESTORED",
    {
      taskId,
      tabId,
      hint: "revive it with --respawn (resumes the tab's pinned conversation when it has one — `get-task` shows `sessionId`; a tab without one replays its recorded launch command)",
      nextCommandArgs: ["api", "send", "--task-id", taskId, "--tab", tabId, "--respawn", "--plain", "--prompt", prompt],
    },
  )
}
