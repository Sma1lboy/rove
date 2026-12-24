import { readFailingChecks } from "../../pr/pr-failing-checks.ts"
import { mergePr, prSettledInto, readPrNow } from "../../pr/pr-now.ts"
import { rerunFailedChecks } from "../../pr/pr-rerun-checks.ts"
import { readReviewComments } from "../../pr/pr-review-comments.ts"
import { requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

export const PR_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "pr.check",
    async handle(payload, ctx) {
      return await readPrNow(ctx.orch, ctx.runtime, requireString(payload, "taskId"), prSettledInto(ctx.outcomes))
    },
  },
  {
    name: "pr.merge",
    blocking: true,
    async handle(payload, ctx) {
      return await mergePr(
        ctx.orch,
        ctx.runtime,
        {
          taskId: requireString(payload, "taskId"),
          url: requireString(payload, "url"),
          headSha: requireString(payload, "headSha"),
        },
        prSettledInto(ctx.outcomes),
      )
    },
  },
  {
    name: "pr.failingChecks",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const task = ctx.orch?.getTask(taskId)
      const prNumber = task?.prStatus?.number
      if (!task?.worktreePath || typeof prNumber !== "number") return { checks: [], totalFailing: 0 }
      return await readFailingChecks({ worktreePath: task.worktreePath, prNumber })
    },
  },
  {
    name: "pr.reviewComments",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const task = ctx.orch?.getTask(taskId)
      const prNumber = task?.prStatus?.number
      if (!task?.worktreePath || typeof prNumber !== "number")
        return { prNumber: null, threads: [], totalUnresolved: 0 }
      return { prNumber, ...(await readReviewComments({ worktreePath: task.worktreePath, prNumber })) }
    },
  },
  {
    name: "pr.rerunFailedChecks",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const task = ctx.orch?.getTask(taskId)
      const prNumber = task?.prStatus?.number
      if (!task?.worktreePath || typeof prNumber !== "number") return { rerunRuns: 0, external: 0 }
      return await rerunFailedChecks({ worktreePath: task.worktreePath, prNumber })
    },
  },
]
