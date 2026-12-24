import type { DaemonTask } from "../contracts/contracts.ts"
import type { DaemonHandlerContext } from "../handlers/handlers.ts"
import { awaitingMenu } from "../handlers/session/handlers-queue.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { ptyScopeFor } from "../pty/pty-alias.ts"
import { displayTaskTitle } from "../tasks/serialize-task.ts"

export function workerLabel(worker: DaemonTask): string {
  const branch = worker.branch ? `, branch ${worker.branch}` : ""
  return `"${displayTaskTitle(worker)}" (task ${worker.id}${branch})`
}

export async function pasteToDispatcher(
  ctx: DaemonHandlerContext,
  worker: DaemonTask,
  text: string,
  opts: { readonly skipWhenRateLimited?: boolean; readonly to?: DaemonTask["dispatcher"] } = {},
): Promise<boolean> {
  const to = opts.to ?? worker.dispatcher
  if (!to || to.taskId === worker.id || to.group) return false
  const seat = ctx.orch.getTask(to.taskId)
  if (!seat || seat.deletion || !seat.worktreePath) return false
  const state = ctx.activity.stateOf(to.taskId, to.tabId)
  if (opts.skipWhenRateLimited && state === "rate_limited") return false
  const atMenu = state === "permission_needed" || awaitingMenu(ctx, to.taskId, to.tabId)
  const held = ctx.promptQueue?.add({ taskId: to.taskId, tabId: to.tabId, text, notice: true, atMenu })
  if (held?.queued) return true
  if (atMenu) return false
  const result = await ctx.runtime
    .deliverPromptToLiveEngineTabDetailed(
      {
        id: seat.id,
        tabId: to.tabId,
        vendor: seat.vendor,
        command: seat.command,
        worktreePath: seat.worktreePath,
        scope: ptyScopeFor(ctx.orch.listTasks(), seat.id),
      },
      text,
    )
    .catch((err: unknown) => {
      logDaemonError("dispatcher-notify", err)
      return null
    })
  if (result?.outcome === "awaiting-permission")
    return (
      ctx.promptQueue?.add({ taskId: to.taskId, tabId: to.tabId, text, notice: true, atMenu: true }).queued === true
    )
  return result?.outcome === "delivered"
}

function formatResumeAt(iso: string): string {
  const at = new Date(iso)
  return Number.isFinite(at.getTime()) ? `${at.toISOString().slice(0, 16).replace("T", " ")} UTC` : iso
}

export async function tellDispatcherQuotaWall(
  ctx: DaemonHandlerContext,
  taskId: string,
  failure: "rate_limit" | "billing",
): Promise<boolean> {
  const worker = ctx.orch.getTask(taskId)
  if (!worker) return false
  const resumeAt = worker.quotaResume?.resumeAt
  const what =
    failure === "billing"
      ? "was stopped by a billing error; it needs a human before it can continue"
      : resumeAt
        ? `hit its usage limit; Rove resumes it automatically at ${formatResumeAt(resumeAt)}`
        : `hit its usage limit with no known reset; it waits until \`rove api resume-quota --task-id ${worker.id}\``
  return pasteToDispatcher(ctx, worker, `[ROVE WORKER] ${workerLabel(worker)} ${what}.`, {
    skipWhenRateLimited: true,
  })
}
