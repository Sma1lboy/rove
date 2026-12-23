import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { addAll } from "./add-all.ts"
import type { GitRunOpts, GitRunResult } from "./git.ts"
import { smallIgnoredPaths } from "./salvage-ignored.ts"

export interface SalvageDeps {
  runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult>
}

export interface SalvageRecord {
  readonly ref: string
  readonly commit: string
  readonly uncaptured: readonly string[]
}

async function gitlinkPaths(git: (args: readonly string[]) => Promise<GitRunResult>, tree: string): Promise<string[]> {
  const out = await git(["ls-tree", "-r", tree])
  if (out.exitCode !== 0) return []
  return out.stdout
    .split("\n")
    .filter((line) => line.startsWith("160000 "))
    .map((line) => line.slice(line.indexOf("\t") + 1))
    .filter((p) => p.length > 0)
}

function branchRefSlug(branch: string | null): string {
  return (
    (branch ?? "")
      // biome-ignore lint/suspicious/noControlCharactersInRegex: git defines its refname rules over exactly these bytes.
      .replace(/[\u0000-\u0020\u007f~^:?*[\\/]+/g, "-")
      .replace(/@\{/g, "-")
      .replace(/\.{2,}/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "") || "detached"
  )
}

export function salvageRef(branch: string | null, now: Date): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z")
  return `refs/rove/salvage/${branchRefSlug(branch)}-${stamp}`
}

async function createSalvageRef(
  git: (args: readonly string[]) => Promise<GitRunResult>,
  preferred: string,
  commit: string,
): Promise<string | null> {
  for (let attempt = 1; attempt <= 50; attempt++) {
    const ref = attempt === 1 ? preferred : `${preferred}-${attempt}`
    if ((await git(["update-ref", ref, commit, ""])).exitCode === 0) return ref
  }
  return null
}

export async function salvageWorktree(
  deps: SalvageDeps,
  exec: ExecHost,
  worktreePath: string,
  now: Date = new Date(),
): Promise<SalvageRecord | null> {
  const git = (args: readonly string[]) => deps.runGit(exec, args, { cwd: worktreePath, allowFail: true })
  try {
    const status = await git(["status", "--porcelain"])
    if (status.exitCode !== 0) return null
    const probe = await smallIgnoredPaths(exec, worktreePath)
    const ignored = probe === "unknown" ? [] : probe
    if (status.stdout.trim().length === 0 && ignored.length === 0) return null

    const indexPath = (await git(["rev-parse", "--git-path", "rove-salvage-index"])).stdout.trim()
    if (!indexPath) return null
    const withIndex = (args: readonly string[], env?: Record<string, string>) =>
      deps.runGit(exec, args, { cwd: worktreePath, allowFail: true, env: { GIT_INDEX_FILE: indexPath, ...env } })

    const head = (await git(["rev-parse", "HEAD"])).stdout.trim()
    const branch = (await git(["rev-parse", "--abbrev-ref", "HEAD"])).stdout.trim()

    try {
      if (head && (await withIndex(["read-tree", head])).exitCode !== 0) return null
      const { out, skipped } = await addAll(withIndex)
      if (out.exitCode !== 0) return null
      if (ignored.length > 0) await withIndex(["add", "-f", "--", ...ignored])
      const tree = (await withIndex(["write-tree"])).stdout.trim()
      if (!tree) return null

      const message = `rove salvage: force-removed worktree ${worktreePath}`
      const commitArgs = head ? ["commit-tree", tree, "-p", head, "-m", message] : ["commit-tree", tree, "-m", message]
      const commit = (await withIndex(commitArgs)).stdout.trim()
      if (!commit) return null

      const ref = await createSalvageRef(git, salvageRef(branch && branch !== "HEAD" ? branch : null, now), commit)
      if (!ref) return null
      return { ref, commit, uncaptured: [...(await gitlinkPaths(git, tree)), ...skipped] }
    } finally {
      await exec.run(["rm", "-f", indexPath], { cwd: worktreePath }).catch(() => undefined)
    }
  } catch {
    return null
  }
}
