import type { SkipReason } from "../../contracts/runnability-contracts.ts"
import { type QuotaResumeOutcome, quotaWaitingTasks, resumeQuotaTask } from "../../quota/quota-resume.ts"
import { evaluateRunnability } from "../../quota/runnability.ts"
import { optionalString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"
import { runnabilityDepsOf } from "./handlers-runnability.ts"

export const QUOTA_RESUME_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "task.resumeQuota",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = optionalString(payload, "taskId")
      if (taskId !== undefined && !ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      const waiting = quotaWaitingTasks(ctx.orch.listTasks(), (id) => ctx.activity.entryOf(id, null))
      const targets = taskId === undefined ? waiting : waiting.filter((task) => task.id === taskId)
      const runnability = {
        check: (id: string, tabId: string | null, ignore?: readonly SkipReason[]) =>
          evaluateRunnability(runnabilityDepsOf(ctx), id, tabId, ignore ? { ignore } : {}),
      }
      const results: (QuotaResumeOutcome | { taskId: string; status: "failed"; error: string })[] = []
      for (const task of targets) {
        try {
          results.push(
            await resumeQuotaTask(
              {
                orch: ctx.orch,
                runtime: ctx.runtime,
                claims: ctx.deliveries.claims,
                socketPath: ctx.daemon.socketPath,
                inbox: ctx.inbox,
                mods: () => ctx.mods ?? null,
                runnability,
              },
              task,
            ),
          )
        } catch (err) {
          results.push({ taskId: task.id, status: "failed", error: err instanceof Error ? err.message : String(err) })
        }
      }
      return { results }
    },
  },
]
