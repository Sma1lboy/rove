import type { DaemonHandlerContext } from "../handlers.ts"

export async function limitToWorktree(ctx: DaemonHandlerContext, worktree: string, path: string): Promise<void> {
  if (ctx.from === undefined) return
  if (!ctx.runtime.refuseFileOutside) throw new Error("this daemon cannot check a file another machine names")
  await ctx.runtime.refuseFileOutside(worktree, path)
}
