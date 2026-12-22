import { requireBuiltinMod } from "../../../mods/builtin-mods.ts"
import type { RepoIssues } from "../../stores/issues-store.ts"
import { requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

export function publishIssueSnapshot(ctx: DaemonHandlerContext, state: RepoIssues): void {
  if (ctx.daemon.hasSubscribersFor?.("issue.snapshot") === false) return
  ctx.bus.publish("issue.snapshot", state)
}

export const ISSUE_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "issue.list",
    async handle(payload, ctx) {
      requireBuiltinMod("kanban", ctx.daemon.homeDir)
      return ctx.issues.list(requireString(payload, "repoRoot"))
    },
  },
  {
    name: "issue.repos",
    async handle(_payload, ctx) {
      requireBuiltinMod("kanban", ctx.daemon.homeDir)
      return { repos: await ctx.issues.repos() }
    },
  },
  {
    name: "issue.mutate",
    async handle(payload, ctx) {
      requireBuiltinMod("kanban", ctx.daemon.homeDir)
      const repoRoot = requireString(payload, "repoRoot")
      const op = payload.op
      const opType = op && typeof op === "object" ? (op as { type?: unknown }).type : undefined
      if (opType === "link" || opType === "update") {
        const taskId = (op as { taskId?: unknown }).taskId
        if (typeof taskId === "string" && taskId.length > 0 && !ctx.orch.getTask(taskId)) {
          throw new Error(`task not found: ${taskId}`)
        }
      }
      const state = await ctx.issues.mutate(repoRoot, payload.op)
      publishIssueSnapshot(ctx, state)
      ctx.mods?.handleUiReport({
        kind: "issue.changed",
        detail: {
          repo: repoRoot,
          ...(payload.op && typeof payload.op === "object" ? { op: payload.op as Record<string, unknown> } : {}),
        },
      })
      return state
    },
  },
]
