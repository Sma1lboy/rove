import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { DEFAULT_CLONE_DIRS } from "../../../state/repos/worktree-clone.ts"
import { parseDirtyPaths } from "../../dirty-paths.ts"
import { smallIgnoredPaths } from "../salvage-ignored.ts"
import type { SalvageDeps } from "../salvage.ts"
import { type Git, LASTING_REFS, commitNames, gitShell, leftBehind, lines, must, unheld } from "./loose-commits.ts"

const MODULE_DIRS = `test ! -d "$1/modules" ||
find "$1/modules" "(" -type d -name objects -o -type f -name HEAD ")" -print0`

export interface InnerRepo {
  readonly path: string
  readonly work: readonly string[]
}

async function onlyHere(git: Git, goesToo: boolean): Promise<string[]> {
  const head = (await git(["rev-parse", "--verify", "--quiet", "HEAD"])).stdout.trim()
  if (!goesToo) return head ? commitNames(git, await unheld(git, [head], LASTING_REFS)) : []
  const fetched = (await git(["rev-parse", "--verify", "--quiet", "FETCH_HEAD"])).stdout.trim()
  const remote = ["--remotes", "--tags", ...(fetched ? [fetched] : [])]
  const branches = lines(await must(git, ["for-each-ref", "--format=%(objectname)", "refs/heads"]))
  const tips = [...new Set([head, ...branches])].filter(Boolean)
  const ids = new Set([...(await unheld(git, tips, remote)), ...(await leftBehind(git, [...remote, ...tips]))])
  return [...(await commitNames(git, [...ids])), ...lines(await must(git, ["stash", "list", "--format=stash %gs"]))]
}

export async function innerRepos(
  deps: SalvageDeps,
  exec: ExecHost,
  worktreePath: string,
  index?: string,
): Promise<InnerRepo[]> {
  const at =
    (cwd: string, before: readonly string[] = [], env?: Record<string, string>): Git =>
    (args) =>
      deps.runGit(exec, [...before, ...args], { cwd, allowFail: true, readOnly: true, env })
  const found = new Map<string, readonly string[]>()
  const add = (name: string, work: readonly string[]) => found.set(name, [...(found.get(name) ?? []), ...work])

  const lookIn = async (top: string, prefix: string, env?: Record<string, string>): Promise<void> => {
    const listed = await must(at(top, [], env), ["ls-files", "-s", "-z"])
    for (const entry of listed.split("\0").filter((line) => line.startsWith("160000 "))) {
      const name = entry.slice(entry.indexOf("\t") + 1)
      const dir = path.join(top, name)
      if (!(await exec.exists(path.join(dir, ".git")))) continue
      const git = at(dir)
      const status = ["status", "--porcelain", "--untracked-files=normal", "--ignore-submodules=dirty"]
      const ignored = await smallIgnoredPaths(exec, dir, DEFAULT_CLONE_DIRS)
      add(prefix + name, parseDirtyPaths(await must(git, status)))
      add(prefix + name, ignored === "unknown" ? ["ignored files that could not be listed"] : ignored)
      if (await exec.exists(path.join(dir, ".git", "HEAD"))) add(prefix + name, await onlyHere(git, true))
      else if (!(await inModules(git))) add(prefix + name, await onlyHere(git, false))
      await lookIn(dir, `${prefix}${name}/`)
    }
  }
  const gitDir = (await must(at(worktreePath), ["rev-parse", "--absolute-git-dir"])).trim()
  const inModules = async (git: Git) =>
    (await must(git, ["rev-parse", "--absolute-git-dir"])).startsWith(`${gitDir}/modules/`)
  await lookIn(worktreePath, "", index ? { GIT_INDEX_FILE: index } : undefined)

  const modules = await exec.run(gitShell(MODULE_DIRS, gitDir), { cwd: worktreePath })
  if (modules.exitCode !== 0) throw new Error(modules.stderr.trim() || `${gitDir}/modules could not be read`)
  const seen = new Set(modules.stdout.split("\0"))
  for (const objects of seen) {
    const dir = path.posix.dirname(objects)
    if (path.posix.basename(objects) !== "objects" || !seen.has(`${dir}/HEAD`)) continue
    const name = dir.slice(`${gitDir}/modules/`.length).replaceAll("/modules/", "/")
    add(name, await onlyHere(at(dir, [`--git-dir=${dir}`, "-c", "core.bare=true"]), true))
  }
  return [...found].map(([name, work]) => ({ path: name, work }))
}
