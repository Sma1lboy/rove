import type { Workflows } from "../../workflow/workflows.ts"
import { objectPayload, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

function workflowsOf(ctx: DaemonHandlerContext): Workflows {
  if (ctx.from !== undefined) throw new Error("WORKFLOW_LOCAL_ONLY: workflows are controlled on their own computer")
  if (!ctx.workflows) throw new Error("this daemon cannot run workflows")
  return ctx.workflows
}

export const WORKFLOW_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "workflow.run",
    handle(payload, ctx) {
      const origin = payload.origin === undefined ? undefined : objectPayload(payload.origin)
      return workflowsOf(ctx).run({
        script: requireString(payload, "script"),
        args: payload.args ?? null,
        repo: requireString(payload, "repo"),
        cwd: requireString(payload, "cwd"),
        ...(origin
          ? { origin: { taskId: requireString(origin, "taskId"), tabId: requireString(origin, "tabId") } }
          : {}),
      })
    },
  },
  {
    name: "workflow.status",
    async handle(payload, ctx) {
      const run = optionalString(payload, "run")
      return run ? await workflowsOf(ctx).status(run) : { runs: await workflowsOf(ctx).list() }
    },
  },
  {
    name: "workflow.stop",
    handle: (payload, ctx) => workflowsOf(ctx).stop(requireString(payload, "run"), optionalString(payload, "step")),
  },
  {
    name: "workflow.resume",
    handle(payload, ctx) {
      const script = optionalString(payload, "script")
      return workflowsOf(ctx).resume(requireString(payload, "run"), {
        ...(script === undefined ? {} : { script }),
        ...(payload.args === undefined ? {} : { args: payload.args }),
      })
    },
  },
]
