import { forwardVerb, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { linkedWorktree, remoteWorkspacesRoot } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import type { ApiParams, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { ApiError, type VerbContext } from "../verbs/types.ts"

function linkFor(ctx: VerbContext, task: SerializedTask) {
  const link = linkedWorktree(task.worktreePath ?? undefined)
  if (!link) return
  if (ctx.caller.forwarded || !task.worktreePath || !pathWithin(remoteWorkspacesRoot(), task.worktreePath))
    throw new ApiError("Expected a direct Rove workspace link", "REMOTE_WORKTREE_UNSUPPORTED")
  return link
}

async function remote(machine: string, verb: string, params: ApiParams) {
  const response = await forwardVerb(requireMachine(machine), verb, params)
  if (!response.ok)
    throw new ApiError(response.error.message, response.error.code, response.error.data as Record<string, unknown>)
  return response.result as Record<string, unknown>
}

function flags(ctx: VerbContext, names: string[]) {
  return Object.fromEntries(names.flatMap((name) => (ctx.args.present(name) ? [[name, ctx.args.str(name)]] : [])))
}

export async function remoteVerify(ctx: VerbContext, task: SerializedTask) {
  const link = linkFor(ctx, task)
  if (!link) return
  if (task.extraRepos?.length)
    throw new ApiError("Review the repositories on each machine separately", "REMOTE_WORKTREE_UNSUPPORTED")
  const writer = task.vendor
  const engine = ctx.args.str("engine")
  const allow = ctx.args.bool("allow-same-engine")
  if (!ctx.args.bool("risk-only") && engine && engine === writer && !allow)
    throw new ApiError(
      "Verifier matches the local writer. Pass --allow-same-engine to override.",
      "VERIFIER_UNAVAILABLE",
    )
  const preferred = engine ?? (writer === "codex" ? "claude" : writer === "claude" ? "codex" : undefined)
  const result = await remote(link.machine, "verify", {
    ...flags(ctx, ["base", "model", "timeout", "risk-only", "if-risky", "dry-run"]),
    "task-id": link.taskId,
    ...(preferred ? { engine: preferred, "allow-same-engine": true } : allow ? { "allow-same-engine": true } : {}),
  })
  return {
    ...result,
    taskId: task.id,
    remoteTaskId: link.taskId,
    machine: link.machine,
    writerVendor: writer ?? "unknown",
  }
}

export async function remoteIntegrate(ctx: VerbContext, tasks: SerializedTask[]) {
  const links = tasks.map((task) => linkFor(ctx, task))
  const first = links.find((link) => link !== undefined)
  if (!first) return
  if (links.some((link) => link?.machine !== first.machine))
    throw new ApiError("Integrate worktrees on one machine at a time", "MIXED_MACHINES")
  const ids = links.map((link) => link?.taskId)
  if (ctx.args.str("check"))
    throw new ApiError("Run --check explicitly on the target machine", "REMOTE_CHECK_REQUIRES_MACHINE", {
      nextCommandArgs: [
        "api",
        "integrate",
        "--machine",
        first.machine,
        "--task-ids",
        ids.join(","),
        "--check",
        ctx.args.require("check"),
      ],
    })
  const result = await remote(first.machine, "integrate", {
    ...flags(ctx, ["limit", "base"]),
    "task-ids": ids.join(","),
  })
  return {
    ...result,
    machine: first.machine,
    remoteTaskIds: Object.fromEntries(tasks.map((task, i) => [task.id, ids[i]])),
  }
}
