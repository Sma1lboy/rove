import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { CheckpointError } from "../checkpoint-error.ts"
import type { GitRunResult } from "../git.ts"
import { type NamedStep, type RewindGit, chunks, entriesAt, putStep, putText, trip } from "./git-read.ts"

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

export async function gitPath({ deps, exec, cwd, gitDir }: RewindGit, name: string): Promise<string> {
  if (gitDir) return path.join(gitDir, name)
  const opts = { cwd, allowFail: true, readOnly: true }
  return (await deps.runGit(exec, ["rev-parse", "--git-path", name], opts)).stdout.trim()
}

export const onIndex = (
  { deps, cwd }: RewindGit,
  index: string,
  args: readonly string[],
  more: { readonly env?: Record<string, string>; readonly readOnly?: boolean } = {},
): NamedStep => ({
  what: `git ${args.find((arg) => !arg.startsWith("-"))}`,
  run: (exec) =>
    deps.runGit(exec, args, { cwd, allowFail: true, ...more, env: { GIT_INDEX_FILE: index, ...more.env } }),
})

export async function tidied<T>(g: RewindGit, body: () => Promise<T>): Promise<T> {
  try {
    return await body()
  } finally {
    await Promise.all(g.tidying ?? [])
  }
}

export async function withTempIndex<T>(
  g: RewindGit,
  body: (gitIdx: TempIndexGit, indexPath: string, drop: () => void) => Promise<T>,
): Promise<T> {
  const { exec, cwd } = g
  const name = `${TEMP_INDEX_PREFIX}${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  const indexPath = await gitPath(g, name)
  if (!indexPath) throw new CheckpointError("CHECKPOINT_FAILED", `${cwd} is not a git work tree`)
  let dropped: Promise<unknown> | undefined
  const drop = () => {
    const files = [indexPath, ...BESIDE.map((end) => indexPath + end)]
    dropped ??= exec.run(["rm", "-f", ...files], { cwd }).catch(() => undefined)
  }
  try {
    return await body((args, env) => onIndex(g, indexPath, args, { env }).run(exec), indexPath, drop)
  } finally {
    drop()
    if (g.tidying && dropped) g.tidying.push(dropped)
    else await dropped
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

export function feedSteps(g: RewindGit, indexPath: string, lines: readonly IndexLine[]): NamedStep[] {
  if (lines.length === 0) return []
  const list = `${indexPath}-lines`
  const rows = lines.map(({ mode, sha, path }) => `${mode} ${sha}\t${path}`)
  const put = chunks(rows, g.exec.isRemote ? undefined : rows.length).map((batch, i) => putStep(g, list, batch, i > 0))
  const args = ["sh", "-c", 'git update-index -z --index-info < "$1"', "sh", list]
  const opts = { cwd: g.cwd, env: { GIT_INDEX_FILE: indexPath } }
  return [...put, { what: "git update-index", run: (exec) => exec.run(args, opts) }]
}

export async function feedIndex(g: RewindGit, indexPath: string, lines: readonly IndexLine[]): Promise<void> {
  if (lines.length > 0) await trip(g, feedSteps(g, indexPath, lines))
}

export async function linesFrom(g: RewindGit, tree: string, paths: readonly string[]): Promise<IndexLine[]> {
  const found = tree ? await entriesAt(g, tree, paths) : new Map<string, IndexLine>()
  const gone = paths.filter((path) => !found.has(path))
  return [...gone.map((path) => ({ mode: "0", sha: "0".repeat(tree.length || 40), path })), ...found.values()]
}
