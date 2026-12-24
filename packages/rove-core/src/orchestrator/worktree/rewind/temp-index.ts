import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { CheckpointError } from "../checkpoint-error.ts"
import type { GitRunResult } from "../git.ts"
import { type RewindGit, chunks, entriesAt, must, putText } from "./git-read.ts"

const TEMP_INDEX_PREFIX = "rove-ckpt-index-"
const STALE_TEMP_INDEX_MINUTES = 60
const BESIDE = ["-was", "-lines"] as const

export type TempIndexGit = (args: readonly string[], extraEnv?: Record<string, string>) => Promise<GitRunResult>

export async function removeStaleTempIndexes(
  exec: ExecHost,
  gitDir: string,
  olderThanMinutes: number = STALE_TEMP_INDEX_MINUTES,
): Promise<void> {
  const match = ["-name", `${TEMP_INDEX_PREFIX}*`, "!", "-name", `${TEMP_INDEX_PREFIX}${process.pid}-*`]
  const old = ["-cmin", `+${olderThanMinutes}`, "-exec", "rm", "-f", "{}", "+"]
  await exec.run(["find", `${gitDir}/`, "-maxdepth", "1", "-type", "f", ...match, ...old]).catch(() => undefined)
}

export async function withTempIndex<T>(
  { deps, exec, cwd }: RewindGit,
  body: (gitIdx: TempIndexGit, indexPath: string) => Promise<T>,
): Promise<T> {
  const name = `${TEMP_INDEX_PREFIX}${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  const indexPath = (
    await deps.runGit(exec, ["rev-parse", "--git-path", name], { cwd, allowFail: true, readOnly: true })
  ).stdout.trim()
  if (!indexPath) throw new CheckpointError("CHECKPOINT_FAILED", `${cwd} is not a git work tree`)
  try {
    return await body(
      (args, extraEnv) =>
        deps.runGit(exec, args, { cwd, allowFail: true, env: { GIT_INDEX_FILE: indexPath, ...extraEnv } }),
      indexPath,
    )
  } finally {
    await exec.run(["rm", "-f", indexPath, ...BESIDE.map((end) => indexPath + end)], { cwd }).catch(() => undefined)
  }
}

export async function listBeside(g: RewindGit, indexPath: string, records: readonly string[]): Promise<string> {
  const list = `${indexPath}-lines`
  for (const [i, batch] of chunks(records, g.exec.isRemote ? undefined : records.length || 1).entries())
    await putText(g, list, batch, i > 0)
  return list
}

export interface IndexLine {
  readonly mode: string
  readonly sha: string
  readonly path: string
}

export async function treeOf(g: RewindGit, lines: readonly IndexLine[]): Promise<string> {
  return withTempIndex(g, async (gitIdx, indexPath) => {
    await feedIndex(g, indexPath, lines)
    const out = await gitIdx(["write-tree"])
    must(out, "write-tree")
    return out.stdout.trim()
  })
}

export async function feedIndex(g: RewindGit, indexPath: string, lines: readonly IndexLine[]): Promise<void> {
  if (lines.length === 0) return
  const list = await listBeside(
    g,
    indexPath,
    lines.map(({ mode, sha, path }) => `${mode} ${sha}\t${path}`),
  )
  must(
    await g.exec.run(["sh", "-c", 'git update-index -z --index-info < "$1"', "sh", list], {
      cwd: g.cwd,
      env: { GIT_INDEX_FILE: indexPath },
    }),
    "git update-index",
  )
}

export async function linesFrom(g: RewindGit, tree: string, paths: readonly string[]): Promise<IndexLine[]> {
  const found = tree ? await entriesAt(g, tree, paths) : new Map<string, IndexLine>()
  const gone = paths.filter((path) => !found.has(path))
  return [...gone.map((path) => ({ mode: "0", sha: "0".repeat(tree.length || 40), path })), ...found.values()]
}
