import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { withDeliveryLock } from "@sma1lboy/rove-core/engine/delivery-lock.ts"
import { resolveCommandProtocol } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { applyTabOps, readDaemonTabs, taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { hostedKeyFor } from "@sma1lboy/rove-daemon/daemon/pty-alias"
import { ptyScopeOf } from "./pty-scope.ts"
import { ensureHostFor } from "./session-failed.ts"
import { ApiError, type ApiRuntime, type PromptTarget, helpStep } from "./types.ts"

const OLD_CONVERSATION = [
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

const REWRITTEN = [...OLD_CONVERSATION, "vendor", "engineCommand"] as const

async function undoReplace(
  daemon: DaemonRpc,
  taskId: string,
  tabId: string,
  before: Readonly<Record<string, unknown>>,
): Promise<void> {
  const set: Record<string, unknown> = {}
  const unset: string[] = []
  for (const field of REWRITTEN) {
    if (before[field] === undefined) unset.push(field)
    else set[field] = before[field]
  }
  await applyTabOps(daemon, taskId, [{ op: "patch", id: tabId, set, unset }])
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
  command: string | undefined,
): Promise<() => Promise<void>> {
  const { runtime, daemon } = ctx
  return withDeliveryLock(`${task.id}::${tabId}::replace`, async () => {
    await assertDeadEngineTab(runtime, daemon, task, tabId)
    const worktree = taskCwd(task)
    if (!worktree) throw new ApiError(`task ${task.id} has no worktree yet`, "NO_WORKTREE")
    const before = ((await readDaemonTabs(daemon, task.id))?.tabs.find((t) => t.id === tabId) ?? {}) as Record<
      string,
      unknown
    >
    const protocol = command ? resolveCommandProtocol(command) : undefined
    const set = protocol ? { vendor: protocol, ...(command !== protocol ? { engineCommand: command } : {}) } : undefined
    const unset = protocol && command === protocol ? [...OLD_CONVERSATION, "engineCommand"] : OLD_CONVERSATION
    const undo = () => undoReplace(daemon, task.id, tabId, before)
    await applyTabOps(daemon, task.id, [{ op: "patch", id: tabId, ...(set ? { set } : {}), unset }])
    const target: PromptTarget = {
      id: task.id,
      worktreePath: worktree,
      kind: task.kind,
      vendor: task.vendor as VendorId | undefined,
      command: task.command,
      modelEffort: task.modelEffort,
      model: task.model,
      ...(task.profile ? { profile: task.profile } : {}),
      repo: task.repo,
    }
    try {
      await runtime.reviveTab(daemon, target, tabId, worktree, { replaceExited: true, awaitEngine: true })
    } catch (error) {
      await undo().catch(() => {})
      throw error
    }
    return undo
  })
}
