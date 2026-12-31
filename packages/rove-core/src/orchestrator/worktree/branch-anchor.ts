import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type { GitRunOpts, GitRunResult } from "./git.ts"
import { LASTING_REFS, unheld } from "./remove/loose-commits.ts"
import { type SalvageRecord, createSalvageRef, salvageRef } from "./salvage.ts"

export interface BranchAnchorDeps {
  runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult>
}

export async function anchorBranchTip(
  deps: BranchAnchorDeps,
  exec: ExecHost,
  repo: string,
  branch: string,
  now: Date = new Date(),
): Promise<SalvageRecord | null> {
  if (!branch || branch === "HEAD") return null
  const git = (args: readonly string[]) => deps.runGit(exec, args, { cwd: repo, allowFail: true })
  const tipOut = await git(["rev-parse", "--verify", `refs/heads/${branch}`])
  const tip = tipOut.stdout.trim()
  if (tipOut.exitCode !== 0 || !tip) return null
  if ((await unheld(git, [tip], [`--exclude=refs/heads/${branch}`, ...LASTING_REFS])).length === 0) return null
  return { ref: await createSalvageRef(git, salvageRef(branch, now), tip), commit: tip, uncaptured: [] }
}
