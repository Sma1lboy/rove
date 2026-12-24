import type { ProjectUse } from "../../runtime/runtime.ts"
import type { DaemonHandlerContext } from "../handlers.ts"

export async function limitToWorktree(ctx: DaemonHandlerContext, worktree: string, path: string): Promise<void> {
  if (ctx.from === undefined) return
  if (!ctx.runtime.refuseFileOutside) throw new Error("this daemon cannot check a file another machine names")
  await ctx.runtime.refuseFileOutside(worktree, path)
}

export async function limitToProjects(ctx: DaemonHandlerContext, path: string, use: ProjectUse): Promise<void> {
  if (ctx.from === undefined) return
  if (!ctx.runtime.refuseUnknownProject) throw new Error("this daemon cannot check a project another machine names")
  await ctx.runtime.refuseUnknownProject(ctx.orch?.listTasks() ?? [], path, use)
}
