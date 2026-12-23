import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { linkedWorktree } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import type { LandPreflight } from "@sma1lboy/rove-core/orchestrator/land-preflight.ts"
import type { VerifyEvidencePacket } from "@sma1lboy/rove-core/verify/types.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { refuseSshSession } from "@sma1lboy/rove-daemon/ssh-session.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { handleVerify } from "../handlers/task/handlers-verify.ts"
import { commitRecovery } from "../handlers/task/lifecycle-recovery.ts"
import { VerbArgs } from "../verbs/flags.ts"
import { ApiError, type VerbContext } from "../verbs/types.ts"
import { VERIFY_VERBS } from "../verbs/verbs-verify.ts"

const run = promisify(execFile)

async function snapshot(ctx: VerbContext, taskId: string) {
  const daemon = daemonOf(ctx)
  const { task } = await daemon.request<{ task: SerializedTask }>("task.get", { taskId })
  refuseSshSession(task, "land --verify", "VERIFY_UNSUPPORTED")
  const cwd = task.worktreePath
  if (!cwd || linkedWorktree(cwd) || task.extraRepos?.length || ctx.args.str("repo")) {
    throw new ApiError("land --verify requires one local worktree", "VERIFY_UNSUPPORTED")
  }
  const { result } = await daemon.request<{ result: LandPreflight }>("task.landPreflight", { taskId })
  if (result.refusal)
    throw new ApiError(result.message ?? result.refusal, result.refusal, {
      ...result,
      ...(result.refusal === "EMPTY_BRANCH_DIRTY_WORKTREE" ? commitRecovery(taskId, result.branch) : {}),
    })
  const git = async (dir: string, ...args: string[]) => (await run("git", args, { cwd: dir })).stdout.trim()
  const [branch, dirty, head, base, tip] = await Promise.all([
    git(cwd, "branch", "--show-current"),
    git(cwd, "status", "--porcelain"),
    git(cwd, "rev-parse", "HEAD"),
    git(result.baseDir, "rev-parse", "HEAD"),
    git(result.baseDir, "rev-parse", "--verify", `refs/heads/${result.branch}`),
  ])
  if (dirty || branch !== result.branch || head !== tip)
    throw new ApiError(
      "Check out the task branch and commit all changes before land --verify",
      "VERIFY_WORKTREE_MISMATCH",
    )
  return { cwd, branch, head, base, destination: result.landedOn }
}

export async function reviewLand(ctx: VerbContext, taskId: string) {
  const before = await snapshot(ctx, taskId)
  const args = new VerbArgs(
    VERIFY_VERBS[0]!,
    new Map([
      ["task-id", taskId],
      ["base", before.base],
      ["if-risky", "true"],
      ["repair", "true"],
    ]),
    ctx.caller,
  )
  const verification = (await handleVerify({ ...ctx, args })) as VerifyEvidencePacket
  if (verification.verdict === "BLOCK") throw new ApiError(verification.summary, "VERIFY_BLOCKED", { verification })
  if (JSON.stringify(await snapshot(ctx, taskId)) !== JSON.stringify(before))
    throw new ApiError("Branch or destination changed during review. Retry land --verify.", "VERIFY_STALE")
  return verification
}
