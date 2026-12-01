import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type { GitRunOpts, GitRunResult } from "./git.ts"
import { type SalvageRecord, salvageRef } from "./salvage.ts"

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
  try {
    const tipOut = await git(["rev-parse", "--verify", `refs/heads/${branch}`])
    const tip = tipOut.stdout.trim()
    if (tipOut.exitCode !== 0 || !tip) return null

    const holders = await git(["for-each-ref", "--contains", tip, "--format=%(refname)"])
    if (holders.exitCode === 0) {
      const others = holders.stdout
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && l !== `refs/heads/${branch}`)
      if (others.length > 0) return null
    }

    const ref = salvageRef(branch, now)
    if ((await git(["update-ref", ref, tip])).exitCode !== 0) return null
    return { ref, commit: tip, uncaptured: [] }
  } catch {
    return null
  }
}
