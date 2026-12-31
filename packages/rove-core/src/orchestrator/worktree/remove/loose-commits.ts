import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type { GitRunResult } from "../git.ts"
import { chunks } from "../rewind/git-read.ts"

export type Git = (args: readonly string[], env?: Record<string, string>) => Promise<GitRunResult>

const ITS_OWN = ["refs/bisect", "refs/rewritten", "refs/worktree"]
const NOT_LASTING = [...ITS_OWN, "refs/rove/checkpoints", "refs/rove/move", "refs/rove/spotlight"]
export const LASTING_REFS = [...NOT_LASTING.map((ref) => `--exclude=${ref}/*`), "--glob=refs/*"]

const STARTED = `cd "$1" && for f in *_HEAD MERGE_AUTOSTASH rebase-merge/* rebase-apply/* sequencer/*; do
case $f in ORIG_HEAD|FETCH_HEAD|*/patch|*/message) continue; esac; test ! -f "$f" || cat "$f" || exit 1; echo; done`
const NAMED = /^(?:(?:pick|revert|edit|reword|squash|fixup|merge|drop)(?: -[cC])? )?([0-9a-f]{7,64})(?=\s|$)/gm
const MADE_HERE = /^\S+ (?:(?:commit|cherry-pick|revert|am)\b|merge\b(?!.*Fast-forward))/

export async function must(git: Git, args: readonly string[], env?: Record<string, string>): Promise<string> {
  const out = await git(args, env)
  if (out.exitCode !== 0) throw new Error(out.stderr.trim().split("\n")[0] || `git ${args[0]} exited ${out.exitCode}`)
  return out.stdout
}

export const gitShell = (script: string, ...args: readonly string[]): string[] => {
  return ["git", "-c", `alias.rove-sh=!f() {\n${script}\n}; f`, "rove-sh", ...args]
}

export const lines = (out: string): string[] => out.split("\n").filter(Boolean)

export async function unheld(git: Git, tips: readonly string[], holders: readonly string[]): Promise<string[]> {
  const found = new Set<string>()
  for (const some of chunks(tips, 1000))
    for (const id of lines(await must(git, ["rev-list", "--ignore-missing", ...some, "--not", ...holders])))
      found.add(id)
  return [...found]
}

export async function leftBehind(git: Git, holders: readonly string[]): Promise<string[]> {
  const log = async (ref: string) => lines((await git(["log", "-g", "--format=%H %gs", ref])).stdout)
  const made = (await log("HEAD")).filter((line) => MADE_HERE.test(line)).map((line) => line.split(" ")[0] ?? "")
  const found = new Set(await unheld(git, [...new Set(made), "ORIG_HEAD"], holders))
  if (found.size === 0) return []
  const replaced = (await log("--branches")).map((line) => line.split(" ")[0] ?? "").filter((id) => found.has(id))
  return unheld(git, [...found], [...holders, ...new Set(replaced)])
}

export async function commitNames(git: Git, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const shown = lines(await must(git, ["log", "--no-walk", "--format=commit %h %s", ...ids.slice(0, 50)]))
  return ids.length > 50 ? [...shown, `${ids.length - 50} more commits`] : shown
}

export async function looseCommits(git: Git, exec: ExecHost, cwd: string): Promise<string[]> {
  const dir = (await must(git, ["rev-parse", "--absolute-git-dir"])).trim()
  const started = await exec.run(gitShell(STARTED, dir), { cwd })
  if (started.exitCode !== 0) throw new Error(started.stderr.trim() || `${dir} could not be read`)
  const own = lines(await must(git, ["for-each-ref", "--format=%(objectname)", ...ITS_OWN]))
  const head = (await git(["rev-parse", "--verify", "--quiet", "HEAD"])).stdout.trim()
  const named = [...started.stdout.matchAll(NAMED)].map((m) => m[1] ?? "")
  const tips = [head, ...own, ...named].filter(Boolean)
  return [...new Set([...(await unheld(git, tips, LASTING_REFS)), ...(await leftBehind(git, LASTING_REFS))])]
}
