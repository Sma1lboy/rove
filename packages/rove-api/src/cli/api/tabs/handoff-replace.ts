import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { resolveCommandProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { withDeliveryLock } from "@sma1lboy/rove-core/engine/session/delivery-lock.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import {
  applyTabOps,
  fieldsBack,
  patchSeededTab,
  readDaemonTabs,
  taskEngineArgv,
} from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { type SerializedTask, refusedAtMenu } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { hostedKeyFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import type { EnginePins } from "../add/add-engine-fields.ts"
import { promptTargetOf } from "../handlers/handler-helpers.ts"
import { assertEngineAcceptsEffort, assertEngineAcceptsModel } from "../handlers/session/handlers-engines.ts"
import { ApiError, type ApiRuntime, helpStep } from "../verbs/types.ts"
import { ptyScopeOf } from "./pty-scope.ts"
import { ensureHostFor } from "./session-failed.ts"

export const OLD_CONVERSATION = [
  "sessionId",
  "spawned",
  "forkFrom",
  "initialPrompt",
  "liveVendor",
  "lastTitle",
  "autoTitle",
] as const

async function assertDeadEngineTab(
  runtime: ApiRuntime,
  daemon: DaemonRpc,
  task: SerializedTask,
  tabId: string,
): Promise<void> {
  const scope = await ptyScopeOf(daemon, task)
  if (hostedKeyFor(task.id, tabId, scope) === null || scope.alias?.tabId === tabId) {
    throw new ApiError(`tab ${tabId} runs under another task's conversation; --replace cannot swap it`, "BAD_FLAG", {
      taskId: task.id,
      tabId,
    })
  }
  const row = (await runtime.taskTabs(task.id, taskEngineArgv(task), scope)).tabs.find((t) => t.id === tabId)
  if (!row || row.kind !== "engine") {
    throw new ApiError(`${tabId} is not an engine conversation; nothing to replace`, "BAD_FLAG", helpStep("send"))
  }
  if (row.viewOf) {
    throw new ApiError(`${tabId} is a view of task ${row.viewOf}'s session; --replace cannot swap it`, "BAD_FLAG", {
      taskId: task.id,
      tabId,
    })
  }
  if (row.alive === false || row.engineAlive === false) return
  throw new ApiError(
    `${tabId}'s engine is still running; --replace only takes over a dead or exited tab. Drop --replace to continue in a shared child task`,
    "TAB_ALIVE",
    { taskId: task.id, tabId },
  )
}

export function withUnsentPrompt(err: unknown, taskId: string, tabId: string, prompt: string): unknown {
  if (!(err instanceof ApiError) || !refusedAtMenu(err)) return err
  return new ApiError(err.message, err.code, {
    ...err.data,
    hint: `${tabId} now runs the new engine; deal with what its terminal shows, then send .prompt there without --replace`,
    prompt,
  })
}

const REWRITTEN = [...OLD_CONVERSATION, "vendor", "engineCommand", "model", "modelEffort"] as const

async function undoReplace(
  daemon: DaemonRpc,
  taskId: string,
  tabId: string,
  before: Readonly<Record<string, unknown>>,
): Promise<void> {
  await applyTabOps(daemon, taskId, [{ op: "patch", id: tabId, ...fieldsBack(before, REWRITTEN) }])
  const host = await ensureHostFor(taskId, "no PTY host to stop the replacement in")
  try {
    await host.rpc.request("pty.kill", { key: `${taskId}::${tabId}`, wait: true })
  } finally {
    host.close()
  }
}

export function replaceDeadTab(
  ctx: { readonly runtime: ApiRuntime; readonly daemon: DaemonRpc },
  task: SerializedTask,
  tabId: string,
  pick: { readonly command?: string } & EnginePins,
): Promise<() => Promise<void>> {
  const { runtime, daemon } = ctx
  return withDeliveryLock(`${task.id}::${tabId}::replace`, async () => {
    await assertDeadEngineTab(runtime, daemon, task, tabId)
    const worktree = taskCwd(task)
    if (!worktree) throw new ApiError(`task ${task.id} has no worktree yet`, "NO_WORKTREE")
    const saved = (await readDaemonTabs(daemon, task.id))?.tabs.find((t) => t.id === tabId)
    const before = (saved ?? {}) as Record<string, unknown>
    const own = pick.command ? {} : (before as { model?: string; modelEffort?: string })
    const model = pick.model ?? (pick.effort !== undefined ? own.model : undefined)
    const effort = pick.effort ?? (pick.model !== undefined ? own.modelEffort : undefined)
    const kept = before.engineCommand ?? before.vendor ?? task.command ?? task.vendor
    const command = pick.command ?? ((model ?? effort) !== undefined ? (kept as string | undefined) : undefined)
    const protocol = command ? resolveCommandProtocol(command) : undefined
    if (protocol && model) assertEngineAcceptsModel(protocol, model, ["api", "engine-list"])
    if (protocol && effort) assertEngineAcceptsEffort(protocol, effort, ["api", "engine-list"])
    const set = protocol
      ? {
          vendor: protocol,
          ...(command !== protocol ? { engineCommand: command } : {}),
          ...(model === undefined ? {} : { model }),
          ...(effort === undefined ? {} : { modelEffort: effort }),
        }
      : undefined
    const unset = [
      ...OLD_CONVERSATION,
      ...(set ? (["engineCommand", "model", "modelEffort"] as const).filter((field) => !(field in set)) : []),
    ]
    if (!(await patchSeededTab(daemon, task.id, tabId, set ?? {}, unset))) {
      throw new ApiError(`could not save the new engine for ${tabId}. Nothing was started.`, "SESSION_FAILED", {
        taskId: task.id,
        tabId,
      })
    }
    const undo = () => undoReplace(daemon, task.id, tabId, before)
    const target = promptTargetOf(task, { worktreePath: worktree })
    try {
      await runtime.reviveTab(daemon, target, tabId, worktree, { replaceExited: true, awaitInput: true })
    } catch (error) {
      if (!refusedAtMenu(error)) await undo().catch(() => {})
      throw error
    }
    return undo
  })
}
