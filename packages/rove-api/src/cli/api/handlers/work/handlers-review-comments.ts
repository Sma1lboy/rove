import type { PrReviewCommentsResult } from "@sma1lboy/rove-daemon/daemon/pr/pr-review-comments.ts"
import { F } from "../../verbs/flags.ts"
import type { VerbContext, VerbSpec } from "../../verbs/types.ts"
import { daemonOf } from "../handler-helpers.ts"

async function handleReviewComments(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  await daemon.request("task.get", { taskId })
  const res = await daemon.request<PrReviewCommentsResult & { prNumber: number | null }>("pr.reviewComments", {
    taskId,
  })
  return { taskId, ...res }
}

export const REVIEW_COMMENTS_VERB: VerbSpec = {
  name: "review-comments",
  brief: "List the unresolved review threads on a task's PR.",
  group: "read",
  summary:
    "List the unresolved review threads on a task's PR, each with its `path` and `line`, so an agent can address review feedback. Returns { taskId, prNumber, threads: [{ path, line, outdated, comments: [{ author, body, url }] }], totalUnresolved }; at most 50 threads. `prNumber: null` = the task has no PR yet. `unavailable` = GitHub could not be asked (gh missing or signed out), which says nothing about open threads.",
  flags: [F.taskId()],
  handler: handleReviewComments,
}
