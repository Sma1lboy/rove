import { rename, rm } from "node:fs/promises"
import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { GitRunResult } from "../git.ts"

const beside = (worktreePath: string, word: string): string =>
  path.join(path.dirname(worktreePath), `.rove-${word}-${path.basename(worktreePath)}`)

export const checkingPath = (worktreePath: string): string => beside(worktreePath, "checking")
export const deletedPath = (worktreePath: string): string => beside(worktreePath, "deleted")

type Git = (args: readonly string[]) => Promise<GitRunResult>

const renamed = (from: string, to: string): Promise<boolean> =>
  rename(from, to).then(
    () => true,
    () => false,
  )

async function moveBack(git: Git, worktreePath: string): Promise<void> {
  const args = ["worktree", "move", checkingPath(worktreePath), worktreePath]
  const moved = await git(args)
  if (moved.exitCode !== 0)
    throw new Error(`${worktreePath} is waiting at ${checkingPath(worktreePath)}: ${moved.stderr.trim()}`)
}

export async function putBackUnchecked(git: Git, exec: ExecHost, worktreePath: string): Promise<boolean> {
  if (!(await exec.exists(checkingPath(worktreePath)))) return false
  await moveBack(git, worktreePath)
  return true
}

async function wipe(exec: ExecHost, dir: string): Promise<string | null> {
  if (!(await exec.exists(dir))) return null
  const said =
    process.platform === "win32"
      ? await rm(dir, { recursive: true, force: true, maxRetries: 3 }).then(() => "", errorMessage)
      : (await exec.run(["rm", "-rf", dir])).stderr.trim()
  return (await exec.exists(dir)) ? said || "the directory could not be deleted" : null
}

export async function wipeDeleted(exec: ExecHost, worktreePath: string): Promise<string | null> {
  const dir = deletedPath(worktreePath)
  const reason = await wipe(exec, dir)
  if (reason === null) return null
  if (!(await exec.exists(worktreePath))) await renamed(dir, worktreePath)
  return reason.replaceAll(dir, worktreePath)
}

export async function setAside(
  git: Git,
  exec: ExecHost,
  worktreePath: string,
  work: { readonly force: true } | { readonly check: (at: string) => Promise<Error | null>; readonly inner?: boolean },
): Promise<boolean> {
  const checking = checkingPath(worktreePath)
  const deleted = deletedPath(worktreePath)
  if (exec.isRemote || (await exec.exists(checking)) || (await wipe(exec, deleted)) !== null) return false
  if ("force" in work) return renamed(worktreePath, deleted)
  if (work.inner) {
    const refused = await work.check(worktreePath)
    if (refused) throw refused
    return renamed(worktreePath, deleted)
  }
  if ((await git(["worktree", "move", worktreePath, checking])).exitCode !== 0) return false
  let refusal: Error | null
  try {
    refusal = await work.check(checking)
  } catch (err) {
    await moveBack(git, worktreePath)
    throw err
  }
  if (refusal === null && (await renamed(checking, deleted))) return true
  await moveBack(git, worktreePath)
  if (refusal) throw refusal
  return false
}
