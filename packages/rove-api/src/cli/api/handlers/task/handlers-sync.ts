import { codeThere, syncThere } from "@sma1lboy/rove-core/machines/code-there.ts"
import type { SyncReposResult } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { syncFailure } from "@sma1lboy/rove-daemon/daemon/worktree/sync-failure.ts"
import { ApiError, type VerbContext, splitDaemonCode } from "../../verbs/types.ts"
import { daemonOf } from "../handler-helpers.ts"

type SyncOutcome = { baseRef: string; alreadyCurrent: boolean } & Partial<Pick<SyncReposResult, "repos">>

export async function sync(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  const repo = ctx.args.str("repo")
  const there = codeThere((await daemon.request<{ task: SerializedTask }>("task.get", { taskId })).task)
  if (there) return { ...(await syncThere(there, repo)), ok: true, taskId, machine: there.machine }
  const res = await daemon.request<{ result: SyncOutcome }>("task.syncBase", { taskId, ...(repo ? { repo } : {}) })
  const failed = syncFailure(res.result.repos)
  if (failed) {
    throw new ApiError(splitDaemonCode(failed.message)?.rest ?? failed.message, failed.code ?? "SYNC_FAILED", {
      taskId,
      failedRepo: failed.repo,
      repos: res.result.repos,
      hint: "the other repos synced; a conflicted merge is left in place in its worktree — resolve and commit it there",
    })
  }
  return { ok: true, taskId, ...res.result }
}
