import { rmdir } from "node:fs/promises"
import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { canonicalize } from "../paths.ts"
import { type SalvageRecord, createSalvageRef, salvageRef } from "../salvage.ts"
import { type RawWorktree, parseWorktreeListPorcelain } from "../worktree-list.ts"
import { type Git, LASTING_REFS, unheld } from "./loose-commits.ts"

function real(at: string): string {
  const found = canonicalize(at)
  const above = path.dirname(at)
  return found !== path.resolve(at) || above === at ? found : path.join(real(above), path.basename(at))
}

export async function worktreeEntry(
  git: Git,
  exec: ExecHost,
  worktreePath: string,
): Promise<(RawWorktree & { readonly linked: boolean }) | undefined> {
  const out = await git(["worktree", "list", "--porcelain"], READ_ONLY_GIT_ENV)
  if (out.exitCode !== 0) return undefined
  const same = (a: string, b: string) => (exec.isRemote ? a === b : real(a) === real(b))
  const all = parseWorktreeListPorcelain(out.stdout)
  const at = all.findIndex((entry) => entry.path !== undefined && same(entry.path, worktreePath))
  return at < 0 ? undefined : { ...all[at], linked: at > 0 }
}

export async function forgetWorktree(git: Git, exec: ExecHost, worktreePath: string): Promise<SalvageRecord | null> {
  if (await exec.exists(`${worktreePath}/.git`)) return null
  const entry = await worktreeEntry(git, exec, worktreePath)
  if (!entry?.path || !entry.linked || entry.locked) return null
  let record: SalvageRecord | null = null
  const { head } = entry
  if (head && !/^0+$/.test(head) && (await unheld(git, [head], LASTING_REFS)).length > 0) {
    const ref = await createSalvageRef(git, salvageRef(path.basename(worktreePath), new Date()), head)
    record = { ref, commit: head, uncaptured: [] }
  }
  if (exec.isRemote) await exec.run(["rmdir", worktreePath])
  else await rmdir(worktreePath).catch(() => {})
  await git(["worktree", "remove", "--force", entry.path])
  return record
}
