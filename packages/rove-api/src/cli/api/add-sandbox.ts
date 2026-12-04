import { updateMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { createSandboxMachine, disposeSandboxMachine, e2bApiKey } from "@sma1lboy/rove-core/machines/sandbox.ts"
import { addOnMachine, checkAddOnMachine } from "./add-remote-workspace.ts"
import { ApiError, type VerbContext, helpStep } from "./types.ts"

export async function addInSandbox(ctx: VerbContext): Promise<unknown> {
  const clash = ctx.args.str("workspace-on") ? "--workspace-on" : ctx.args.bool("no-worktree") ? "--no-worktree" : null
  if (clash) {
    throw new ApiError(
      `--sandbox puts the task in a new sandbox: it conflicts with ${clash} (to use a running sandbox, pass --workspace-on <its machine> instead)`,
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  if (!e2bApiKey()) {
    throw new ApiError(
      "--sandbox e2b needs an E2B key: run `rove machine sandbox login e2b`, add it in Connectors → E2B, or set E2B_API_KEY",
      "E2B_UNAVAILABLE",
      helpStep("add"),
    )
  }
  checkAddOnMachine(ctx)
  const entry = await createSandboxMachine({})
  try {
    const added = (await addOnMachine(ctx, entry.alias, { clone: true })) as { taskId?: string; remoteTaskId?: string }
    if (entry.sandbox && added.taskId)
      updateMachine(entry.alias, {
        sandbox: { ...entry.sandbox, owner: added.taskId, ownerRemote: added.remoteTaskId },
      })
    return added
  } catch (err) {
    await disposeSandboxMachine(entry.alias).catch(() => undefined)
    throw err
  }
}
