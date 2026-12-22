import { taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import {
  DEFAULT_FEEDBACK_KIND,
  FEEDBACK_KINDS,
  isFeedbackKind,
  submitFeedback,
} from "@sma1lboy/rove-core/lib/node/feedback.ts"
import { taskRepos } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { activityView, readActivityRegistry } from "../../tabs/activity-view.ts"
import { ptyScopeOf } from "../../tabs/pty-scope.ts"
import { ApiError, type VerbContext } from "../../verbs/types.ts"
import { DEFAULT_BATCH_CONCURRENCY, mapConcurrent, parseTaskIds } from "../batch-helpers.ts"
import { daemonOf, repoFilter } from "../handler-helpers.ts"
import { readRunnability } from "../session/handlers-runnability.ts"

export async function collect(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const { args, runtime } = ctx
  const idsFlag = args.str("task-ids")
  const repoFlag = args.path("repo")
  const groupFlag = args.str("group")

  let taskIds: string[]
  let unresolvableRepos: readonly string[] = []
  if (idsFlag) {
    taskIds = parseTaskIds(idsFlag)
  } else if (repoFlag || groupFlag) {
    const tasks = await taskRows(daemon, ["id", "repo", "groupId"])
    const filter = repoFlag
      ? await repoFilter(
          runtime,
          repoFlag,
          tasks.map((t) => t.repo),
        )
      : null
    unresolvableRepos = filter?.unresolvableRepos ?? []
    taskIds = []
    for (const t of tasks) {
      if (groupFlag && t.groupId !== groupFlag) continue
      if (filter && !filter.matches(t.repo)) continue
      taskIds.push(t.id)
    }
  } else {
    throw new ApiError("collect needs --task-ids id1,id2, --group GROUPID, or --repo PATH", "MISSING_TARGET")
  }

  const registry = await readActivityRegistry(daemon)

  const out = await mapConcurrent(taskIds, DEFAULT_BATCH_CONCURRENCY, async (taskId) => {
    const { task } = await daemon.request<{ task: SerializedTask }>("task.get", { taskId })
    const { tabs, running } = await runtime.taskTabs(taskId, taskEngineArgv(task), await ptyScopeOf(daemon, task))
    const repos = taskRepos(task)
    const signals = await Promise.all(
      repos.map(async (r) => ({
        changes: r.worktreePath ? await runtime.readWorktreeChanges(r.worktreePath) : null,
        base: r.worktreePath
          ? await runtime.readBranchSignals(r.worktreePath, r.baseRef)
          : { baseRef: null, ahead: null, behind: null, diff: null },
      })),
    )
    const { changes, base } = signals[0] ?? { changes: null, base: null }
    const activity = await activityView(registry, task)
    const runnability = await readRunnability(daemon, task.id)
    return {
      taskId: task.id,
      title: task.title,
      branch: task.branch,
      worktreePath: task.worktreePath,
      vendor: task.vendor,
      status: task.status,
      ...(task.groupId ? { groupId: task.groupId } : {}),
      ...(task.report ? { report: task.report } : {}),
      ...(task.dispatcher ? { dispatcher: task.dispatcher } : {}),
      running,
      activity,
      ...(runnability ? { runnability } : {}),
      tabs,
      changes,
      base,
      ...(task.extraRepos?.length
        ? {
            repos: repos.map((r, i) => ({
              name: r.name,
              branch: r.branch,
              worktreePath: r.worktreePath,
              changes: signals[i]?.changes ?? null,
              base: signals[i]?.base ?? null,
            })),
          }
        : {}),
    }
  })
  return { tasks: out, ...(unresolvableRepos.length > 0 ? { unresolvableRepos } : {}) }
}

export async function feedback(ctx: VerbContext): Promise<unknown> {
  const kind = ctx.args.str("kind") ?? DEFAULT_FEEDBACK_KIND
  if (!isFeedbackKind(kind)) throw new ApiError(`--kind must be one of ${FEEDBACK_KINDS.join(", ")}`, "BAD_FLAG")
  const result = await submitFeedback({ title: ctx.args.require("title"), body: ctx.args.require("body"), kind })
  return { ok: true, ...result }
}
