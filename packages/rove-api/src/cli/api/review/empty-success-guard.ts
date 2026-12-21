import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace.ts"
import { ownSession } from "../runtime/dispatcher.ts"
import { ApiError, type VerbContext } from "../verbs/types.ts"

export async function assertNotEmptySuccess(daemon: DaemonRpc, ctx: VerbContext, prompt: string): Promise<void> {
  if (ctx.args.bool("allow-empty")) return
  if (!/^\s*succeeded\s*[:\uff1a]/i.test(prompt)) return
  await refuseIfEmptyBranch(daemon, ctx, async () => true, [
    "api",
    "send",
    ...(ctx.args.str("task-id") ? ["--task-id", ctx.args.str("task-id") as string] : []),
    ...(ctx.args.str("tab") ? ["--tab", ctx.args.str("tab") as string] : []),
    "--allow-empty",
    "--prompt",
    prompt,
  ])
}

export async function assertNotEmptyDoneReport(
  daemon: DaemonRpc,
  ctx: VerbContext,
  report: { delivery: string; outcome: string; summary: string; evidence?: readonly string[]; next?: string },
): Promise<void> {
  if (ctx.args.bool("allow-empty") || report.outcome !== "done") return
  const fromSend = async (taskId: string) => {
    const { deliveries } = await daemon.request<{ deliveries: { id: string; source: string }[] }>("delivery.list", {
      taskId,
    })
    return deliveries.find((d) => d.id === report.delivery)?.source === "send"
  }
  await refuseIfEmptyBranch(daemon, ctx, fromSend, [
    "api",
    "report",
    "--delivery",
    report.delivery,
    "--outcome",
    "done",
    "--summary",
    report.summary,
    ...(report.evidence ?? []).flatMap((e) => ["--evidence", e]),
    ...(report.next ? ["--next", report.next] : []),
    "--allow-empty",
  ])
}

async function refuseIfEmptyBranch(
  daemon: DaemonRpc,
  ctx: VerbContext,
  applies: (selfTaskId: string) => Promise<boolean>,
  nextCommandArgs: string[],
): Promise<void> {
  const self = await ownSession(daemon)
  if (!self) return
  let sender: SerializedTask
  try {
    if (!(await applies(self.taskId))) return
    sender = (await daemon.request<{ task: SerializedTask }>("task.get", { taskId: self.taskId })).task
  } catch {
    return
  }
  if (!workspaceCapabilities(sender).ownsBranch) return
  if (!sender.worktreePath) return
  let ahead: number | null
  try {
    ahead = (await ctx.runtime.readBranchSignals(sender.worktreePath, sender.baseRef)).ahead
  } catch {
    return
  }
  if (ahead !== 0) return
  const branch = sender.branch || "your branch"
  throw new ApiError(
    `refusing to report success: ${branch} has 0 commits — "succeeded" means COMMITTED, and this report would reach the coordinator as a clean success with nothing to land`,
    "EMPTY_SUCCESS_REPORT",
    {
      taskId: self.taskId,
      branch,
      hint: "commit your work with a real message and run it again — or, if this task genuinely produced no commits (an investigation or a review), re-run with --allow-empty to say so explicitly",
      nextCommandArgs,
    },
  )
}
