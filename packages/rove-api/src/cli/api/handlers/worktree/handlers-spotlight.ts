import type {
  SpotlightDisableResult,
  SpotlightEnableResult,
  SpotlightStatusResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/spotlight-contracts.ts"
import { F } from "../../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../../verbs/types.ts"
import { daemonOf } from "../handler-helpers.ts"

async function resolveRepoFlag(ctx: VerbContext): Promise<string | undefined> {
  const raw = ctx.args.str("repo")
  if (!raw) return undefined
  const resolved = ctx.args.repoPath("repo", raw)
  const probe = await ctx.runtime.inspectRepo(resolved)
  if (!probe.usable) {
    throw new ApiError(
      `--repo ${raw} is not a readable git repository (resolved to ${probe.root})`,
      "REPO_UNRESOLVABLE",
    )
  }
  return probe.root
}

async function handleSpotlight(ctx: VerbContext): Promise<unknown> {
  const on = ctx.args.bool("on") === true
  const off = ctx.args.bool("off") === true
  const status = ctx.args.bool("status") === true
  if ([on, off, status].filter(Boolean).length > 1) {
    throw new ApiError("spotlight accepts at most one of --on, --off, or --status", "BAD_FLAG")
  }

  const taskId = ctx.args.str("task-id")
  const hasRepo = ctx.args.str("repo") !== undefined
  const mode = off ? "off" : status ? "status" : on || taskId ? "on" : "status"

  if (mode === "on") {
    if (!taskId) {
      throw new ApiError("spotlight --on requires --task-id", "BAD_FLAG", {
        hint: "pass --task-id <id> from `rove api list`",
        nextCommandArgs: ["api", "list"],
      })
    }
    if (hasRepo) {
      throw new ApiError(
        "--repo cannot be combined with spotlight --on (the task already determines its repo)",
        "BAD_FLAG",
      )
    }
    return daemonOf(ctx).request<SpotlightEnableResult>("worktree.spotlightEnable", { taskId })
  }

  const repo = await resolveRepoFlag(ctx)
  const payload = {
    ...(taskId ? { taskId } : {}),
    ...(repo ? { repo } : {}),
  }

  if (mode === "off") {
    return daemonOf(ctx).request<SpotlightDisableResult>("worktree.spotlightDisable", payload)
  }
  return daemonOf(ctx).request<SpotlightStatusResult>("worktree.spotlightStatus", payload)
}

export const SPOTLIGHT_VERB: VerbSpec = {
  name: "spotlight",
  brief: "Mirror a task's worktree files live into its main checkout.",
  group: "worktree",
  summary:
    "Mirror a local managed single-repo task's worktree files live into its main repository checkout without changing branches or HEAD, so path-bound tools (Xcode, Android Studio, local servers) run the task's latest code. Requires a clean main repo, records a baseline backup ref (`refs/rove/spotlight/baseline`), watches the worktree with 300ms debounce (ignoring `.git` and gitignored paths), and restores the main repo losslessly on `--off`, task deletion, or daemon exit. Only one task per main repo may hold Spotlight at a time (refuses with `SPOTLIGHT_ACTIVE` if another task is active). Default mode is `--on` when `--task-id` is given, else `--status`.",
  flags: [
    F.taskId(false),
    F.repo(false),
    {
      name: "on",
      type: "bool",
      description: "Enable Spotlight for --task-id (default when --task-id is passed without --off or --status).",
    },
    {
      name: "off",
      type: "bool",
      description:
        "Disable Spotlight, stop watching, and restore the main repo working tree to its pre-spotlight baseline.",
    },
    {
      name: "status",
      type: "bool",
      description: "Show active Spotlight status (optionally filtered by --repo or --task-id).",
    },
  ],
  handler: handleSpotlight,
}
