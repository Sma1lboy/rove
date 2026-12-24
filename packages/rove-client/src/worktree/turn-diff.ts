import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { type CheckpointDeps, listCheckpoints } from "@sma1lboy/rove-core/orchestrator/worktree/checkpoint.ts"
import { workSince } from "@sma1lboy/rove-core/orchestrator/worktree/rewind/work-since.ts"
import { type WorktreeGitResult, runWorktreeGit } from "@sma1lboy/rove-core/worktree/content.ts"
import { type DiffArgs, type PreviewData, runDiff } from "@sma1lboy/rove-core/worktree/preview-core.ts"
import { isWorktreeRelative } from "./review-read.ts"

export interface TurnRef {
  readonly n: number
  readonly at: string
}

export type TurnDiff = PreviewData & { readonly turn: { readonly n: number; readonly live: boolean } }

const deps: CheckpointDeps = {
  async runGit(exec, args, opts) {
    const env = opts.readOnly ? { ...opts.env, ...READ_ONLY_GIT_ENV } : opts.env
    const r = await exec.run(["git", ...args], { cwd: opts.cwd, env })
    return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode }
  },
}

export async function worktreeTurns(worktreePath: string, ownerId: string): Promise<TurnRef[]> {
  const list = await listCheckpoints(deps, execHostForWorktreePath(worktreePath), worktreePath, ownerId)
  return list.filter((c) => !c.kind).map((c) => ({ n: c.n, at: c.at }))
}

async function parentOf(worktreePath: string, commit: string): Promise<string> {
  const res = await runWorktreeGit(worktreePath, ["rev-parse", "--verify", "--quiet", `${commit}^`])
  if (res.status === 0) return res.stdout.trim()
  return (await runWorktreeGit(worktreePath, ["hash-object", "-t", "tree", "/dev/null"])).stdout.trim()
}

export async function worktreeTurnDiff(
  worktreePath: string,
  ownerId: string,
  relPath: string,
  opts: { turn?: number; ignoreWhitespace?: boolean } = {},
): Promise<TurnDiff> {
  if (!isWorktreeRelative(relPath)) throw new ApiError("path must be relative to the worktree", "BAD_ARGS")
  const exec = execHostForWorktreePath(worktreePath)
  const all = await listCheckpoints(deps, exec, worktreePath, ownerId)
  const i = opts.turn === undefined ? all.findLastIndex((c) => !c.kind) : all.findIndex((c) => c.n === opts.turn)
  const newest = all.at(-1)
  const at = all[i] ?? (opts.turn === undefined ? newest : undefined)
  if (!at) {
    if (opts.turn === undefined) throw new ApiError("this session has no turn checkpoints yet", "NO_CHECKPOINT")
    throw new ApiError(`no checkpoint ${opts.turn} in this session`, "CHECKPOINT_NOT_FOUND")
  }
  const show = (range: readonly string[], turn: TurnDiff["turn"], env?: Readonly<Record<string, string>>) => {
    const diffArgs: DiffArgs = (...extra) => [
      "--literal-pathspecs",
      "diff",
      ...extra,
      ...(opts.ignoreWhitespace ? ["-w"] : []),
      ...range,
      "--",
      relPath,
    ]
    return runDiff(worktreePath, relPath, diffArgs, env).then((res) => shown(res, turn))
  }
  if (opts.turn === undefined && newest) {
    const g = { deps, exec, cwd: worktreePath }
    const live = await workSince(g, newest, (tree, env) =>
      show([newest.commit, tree], { n: newest.n, live: true }, env),
    )
    if (live) return live
  }
  const from = all[i - 1]?.commit ?? (await parentOf(worktreePath, at.commit))
  return show([from, at.commit], { n: at.n, live: false })
}

function shown(res: WorktreeGitResult, turn: TurnDiff["turn"]): TurnDiff {
  if (res.status !== 0) return { kind: "error", message: res.stderr.trim() || `git diff exited ${res.status}`, turn }
  return res.stdout.trim() ? { kind: "diff", text: res.stdout, turn } : { kind: "empty", turn }
}
