import {
  type SandboxProvider,
  type SandboxSize,
  createSandboxMachine,
  disposeSandboxMachine,
  isSandboxProvider,
  isSandboxSize,
  noGithubInSandbox,
  ownSandbox,
  sandboxApiKey,
  sandboxGithubAllowed,
  sandboxKeyEnv,
  sandboxLabel,
} from "@sma1lboy/rove-core/machines/sandbox.ts"
import { ApiError, type VerbContext, helpStep } from "../verbs/types.ts"
import { addOnMachine, checkAddOnMachine } from "./add-remote-workspace.ts"

export async function addInSandbox(ctx: VerbContext): Promise<unknown> {
  const clash = ctx.args.str("workspace-on") ? "--workspace-on" : ctx.args.bool("no-worktree") ? "--no-worktree" : null
  if (clash) {
    throw new ApiError(
      `--sandbox puts the task in a new sandbox: it conflicts with ${clash} (to use a running sandbox, pass --workspace-on <its machine> instead)`,
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  const rawProvider = ctx.args.str("sandbox")
  if (!isSandboxProvider(rawProvider)) {
    throw new ApiError(
      `--sandbox takes ${["e2b", "daytona"].join(" or ")} (got "${rawProvider ?? ""}")`,
      "BAD_FLAG",
      helpStep("add"),
    )
  }
  const provider: SandboxProvider = rawProvider
  const rawSize = ctx.args.str("sandbox-size")
  if (rawSize !== undefined && !isSandboxSize(rawSize)) {
    throw new ApiError(`--sandbox-size takes small, medium or large (got "${rawSize}")`, "BAD_FLAG", helpStep("add"))
  }
  if (rawSize !== undefined && provider !== "daytona") {
    throw new ApiError("--sandbox-size only applies to --sandbox daytona", "CONFLICTING_FLAGS", helpStep("add"))
  }
  const size: SandboxSize | undefined = isSandboxSize(rawSize) ? rawSize : undefined
  if (!sandboxApiKey(provider)) {
    const label = sandboxLabel(provider)
    throw new ApiError(
      `--sandbox ${provider} needs a ${label} key: run \`rove machine sandbox login ${provider}\`, add it in Connectors → ${label}, or set ${sandboxKeyEnv(provider)}`,
      provider === "e2b" ? "E2B_UNAVAILABLE" : "DAYTONA_UNAVAILABLE",
      helpStep("add"),
    )
  }
  checkAddOnMachine(ctx)
  const entry = await createSandboxMachine({ provider, ...(size ? { size } : {}) })
  try {
    const added = await addOnMachine(ctx, entry.alias, { clone: true })
    ownSandbox(entry.alias, added)
    if (provider !== "daytona" || sandboxGithubAllowed(provider)) return added
    const notice = noGithubInSandbox(provider)
    return added && typeof added === "object" ? { ...(added as Record<string, unknown>), sandboxNotice: notice } : added
  } catch (err) {
    await disposeSandboxMachine(entry.alias).catch(() => undefined)
    throw err
  }
}
