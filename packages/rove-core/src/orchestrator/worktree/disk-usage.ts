import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { duKb, parseIgnoredPaths } from "@sma1lboy/rove-core/orchestrator/worktree/salvage-ignored.ts"

export interface CheckoutUsage {
  readonly exists: boolean | null
  readonly bytes: number | null
  readonly ignoredBytes: number | null
}

export async function measureCheckout(exec: ExecHost, worktreePath: string): Promise<CheckoutUsage> {
  const exists = await checkoutExists(exec, worktreePath)
  if (exists !== true) return { exists, bytes: null, ignoredBytes: null }
  return {
    exists: true,
    bytes: await totalBytes(exec, worktreePath),
    ignoredBytes: await ignoredBytes(exec, worktreePath),
  }
}

async function checkoutExists(exec: ExecHost, worktreePath: string): Promise<boolean | null> {
  try {
    const probe = await exec.run([
      "sh",
      "-c",
      '[ -e "$1" ] && exit 0; [ -d "$2" ] && [ -x "$2" ] && exit 1; exit 2',
      "rove-checkout-exists",
      worktreePath,
      path.posix.dirname(worktreePath),
    ])
    return probe.exitCode === 0 ? true : probe.exitCode === 1 ? false : null
  } catch {
    return null
  }
}

async function totalBytes(exec: ExecHost, worktreePath: string): Promise<number | null> {
  try {
    const du = await exec.run(["du", "-sk", "--", worktreePath])
    if (du.exitCode !== 0) return null
    const kb = /^\s*(\d+)/.exec(du.stdout)?.[1]
    return kb ? Number.parseInt(kb, 10) * 1024 : null
  } catch {
    return null
  }
}

async function ignoredBytes(exec: ExecHost, worktreePath: string): Promise<number | null> {
  try {
    const status = await exec.run(["git", "status", "--porcelain", "-z", "--ignored", "--untracked-files=normal"], {
      cwd: worktreePath,
      env: READ_ONLY_GIT_ENV,
    })
    if (status.exitCode !== 0 || status.stderr.trim() !== "") return null
    const paths = parseIgnoredPaths(status.stdout)
    if (paths.length === 0) return 0
    let kb = 0
    const sizes = await duKb(exec, worktreePath, paths, { requireSuccess: true })
    for (const p of paths) {
      const size = sizes.get(p)
      if (size === undefined) return null
      kb += size
    }
    return kb * 1024
  } catch {
    return null
  }
}
