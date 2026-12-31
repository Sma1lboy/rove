import { randomUUID } from "node:crypto"
import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { LostWork } from "@sma1lboy/rove-daemon/daemon/contracts/child-contracts.ts"
import { DEFAULT_CLONE_DIRS } from "../../state/repos/worktree-clone.ts"
import { parseDirtyPaths } from "../dirty-paths.ts"
import { addAll } from "./add-all.ts"
import { FALLBACK_IDENTITY, NO_IDENTITY } from "./checkpoint.ts"
import type { GitRunOpts, GitRunResult } from "./git.ts"
import { hiddenEdits } from "./remove/hidden-edits.ts"
import { type InnerRepo, innerRepos } from "./remove/inner-repos.ts"
import { type Git, commitNames, lines, looseCommits, must } from "./remove/loose-commits.ts"
import { chunks } from "./rewind/git-read.ts"
import { smallIgnoredPaths } from "./salvage-ignored.ts"

export interface SalvageDeps {
  runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult>
}

export interface SalvageRecord {
  readonly ref: string
  readonly commit: string
  readonly uncaptured: readonly string[]
}

export interface Salvaged {
  readonly record: SalvageRecord | null
  readonly lost: LostWork | null
}

export interface SalvageOpts {
  readonly now?: Date
  readonly onlyCommits?: boolean
  readonly trial?: boolean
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

export async function createSalvageRef(git: Git, preferred: string, commit: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const ref = attempt === 1 ? preferred : `${preferred}-${attempt}`
    const made = await git(["update-ref", ref, commit, ""])
    const now = (await git(["rev-parse", "--verify", "--quiet", ref])).stdout.trim()
    if (made.exitCode === 0 && now === commit) return ref
    if (attempt === 50 || !now) throw new Error(`${ref} could not be written: ${made.stderr.trim()}`)
  }
}

export async function salvageWorktree(
  deps: SalvageDeps,
  exec: ExecHost,
  worktreePath: string,
  opts: SalvageOpts = {},
): Promise<Salvaged> {
  const git: Git = (args, env) => deps.runGit(exec, args, { cwd: worktreePath, allowFail: true, env })
  let found = [`everything in ${worktreePath}`]
  try {
    const out = await must(git, ["status", "--porcelain", "--untracked-files=normal"], READ_ONLY_GIT_ENV)
    const dirty = [...new Set([...parseDirtyPaths(out), ...(await hiddenEdits(exec, worktreePath))])]
    const large: string[] = []
    const onLarge = (p: string) => {
      if (!DEFAULT_CLONE_DIRS.includes(path.posix.basename(p))) large.push(p)
    }
    const probe = opts.onlyCommits ? [] : await smallIgnoredPaths(exec, worktreePath, [], onLarge)
    const ignored = probe === "unknown" ? [] : probe
    if (probe === "unknown") large.push("ignored files that could not be listed")
    const loose = await looseCommits(git, exec, worktreePath)
    found = [...dirty, ...ignored, ...large, ...(await commitNames(git, loose))]
    if (found.length === large.length) {
      const names = [...large, ...workIn(await innerRepos(deps, exec, worktreePath))]
      return { record: null, lost: names.length > 0 ? { names } : null }
    }

    const head = (await git(["rev-parse", "--verify", "--quiet", "HEAD"])).stdout.trim()
    const branch = (await git(["symbolic-ref", "--quiet", "--short", "HEAD"])).stdout.trim()
    const { tree, missing, inner, reason } = await snapshotTree(deps, exec, worktreePath, head, ignored)
    const tips = loose.length > 0 ? lines(await must(git, ["merge-base", "--independent", ...loose])) : []
    const parents = [...new Set([head, ...tips])].filter(Boolean).flatMap((id) => ["-p", id])
    const args = ["commit-tree", tree, ...parents, "-m", `rove salvage: removed worktree ${worktreePath}`]
    const noIdentity = (await git(["var", "GIT_COMMITTER_IDENT"])).exitCode === NO_IDENTITY
    const commit = (await must(git, args, noIdentity ? FALLBACK_IDENTITY : undefined)).trim()
    await must(git, ["rev-list", "--objects", "--quiet", commit, ...(head ? ["--not", head] : [])])

    const names = [...missing, ...large, ...workIn(inner)]
    const uncaptured = [...missing, ...large, ...inner.filter((r) => r.work.length > 0).map((r) => r.path)]
    const lost = names.length > 0 ? { names, ...(reason ? { reason } : {}) } : null
    if (opts.trial) return { record: null, lost }
    const ref = await createSalvageRef(git, salvageRef(branch || null, opts.now ?? new Date()), commit)
    return { record: { ref, commit, uncaptured }, lost }
  } catch (err) {
    return { record: null, lost: { names: found, reason: errorMessage(err) } }
  }
}

const workIn = (inner: readonly InnerRepo[]): string[] =>
  inner.filter(({ work }) => work.length > 0).map((repo) => `${repo.path} (${repo.work.join(", ")})`)

interface Written {
  readonly tree: string
  readonly missing: readonly string[]
  readonly inner: readonly InnerRepo[]
  readonly reason?: string
}

async function snapshotTree(
  deps: SalvageDeps,
  exec: ExecHost,
  cwd: string,
  head: string,
  ignored: readonly string[],
): Promise<Written> {
  const index = await must(
    (args) => deps.runGit(exec, args, { cwd }),
    ["rev-parse", "--git-path", `rove-salvage-index-${randomUUID()}`],
  )
  const file = index.trim()
  const git: Git = (args, env) =>
    deps.runGit(exec, args, { cwd, allowFail: true, env: { GIT_INDEX_FILE: file, ...env } })
  const adding =
    (more: readonly string[]): Git =>
    ([, ...args], env) =>
      git(["-c", "core.safecrlf=false", "add", "--ignore-errors", ...more, ...args], env)
  try {
    if (head) await must(git, ["read-tree", head])
    const added = [await addAll(adding([]))]
    for (const some of chunks(ignored)) {
      const specs = some.map((name) => `:(top,literal)${name}`)
      const all = await addAll(adding(["-f"]), "-A", specs)
      if (all.out.exitCode === 0 && all.skipped.length === 0) continue
      for (const spec of specs) added.push(await addAll(adding(["-f"]), "-A", [spec]))
    }
    const tree = (await must(git, ["write-tree"])).trim()
    const left = [
      await must(git, ["diff-files", "--name-only", "--ignore-submodules=dirty", "-z"]),
      await must(git, ["ls-files", "-o", "--exclude-standard", "-z"]),
    ]
    for (const some of chunks(ignored))
      left.push(await must(git, ["ls-files", "-o", "-z", "--", ...some.map((name) => `:(top,literal)${name}`)]))
    const names = left.flatMap((out) => out.split("\0")).filter(Boolean)
    const missing = [...added.flatMap((a) => a.skipped), ...names.map((n) => n.replace(/\/$/, ""))]
    const reason = added
      .find(({ out }) => out.exitCode !== 0)
      ?.out.stderr.trim()
      .split("\n")[0]
    return { tree, missing: [...new Set(missing)], inner: await innerRepos(deps, exec, cwd, file), reason }
  } finally {
    await exec.run(["rm", "-f", file, `${file}.lock`], { cwd }).catch(() => undefined)
  }
}
