import { createSandboxMachine, disposeSandboxMachine, e2bApiKey } from "@sma1lboy/rove-core/machines/sandbox.ts"
import { addOnMachine, checkAddOnMachine } from "./add-remote-workspace.ts"
import { ApiError, type VerbContext, helpStep } from "./types.ts"

export async function addInSandbox(ctx: VerbContext): Promise<unknown> {
  const clash = ctx.args.str("workspace-on") ? "--workspace-on" : ctx.args.bool("no-worktree") ? "--no-worktree" : null
  if (clash) {
    throw new ApiError(
      `--sandbox puts the task in a new sandbox: it conflicts with ${clash}`,
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  if (!e2bApiKey()) {
    throw new ApiError(
      "--sandbox e2b needs an E2B key: set E2B_API_KEY in the environment or in ~/.env",
      "E2B_UNAVAILABLE",
      helpStep("add"),
    )
  }
  checkAddOnMachine(ctx)
  const entry = await createSandboxMachine({})
  try {
    return await addOnMachine(ctx, entry.alias, { clone: true })
  } catch (err) {
    await disposeSandboxMachine(entry.alias).catch(() => undefined)
    throw err
  }
}
