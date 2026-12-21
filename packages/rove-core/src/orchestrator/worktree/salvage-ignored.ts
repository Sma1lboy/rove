import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"

export const MAX_IGNORED_ENTRY_KB = 64 * 1024

export function parseIgnoredPaths(stdoutZ: string): string[] {
  return stdoutZ
    .split("\0")
    .filter((entry) => entry.startsWith("!! "))
    .map((entry) => entry.slice(3))
    .filter((p) => p.length > 0)
}

const DU_ARGV_BUDGET_BYTES = 96 * 1024

export function parseDuKb(stdout: string): Map<string, number> {
  const sizes = new Map<string, number>()
  for (const line of stdout.split("\n")) {
    const m = /^(\d+)\s+(.+)$/.exec(line.trim())
    if (m?.[1] && m[2]) sizes.set(m[2], Number.parseInt(m[1], 10))
  }
  return sizes
}

export async function duKb(
  exec: ExecHost,
  worktreePath: string,
  paths: readonly string[],
  options: { requireSuccess?: boolean } = {},
): Promise<Map<string, number>> {
  const sizes = new Map<string, number>()
  const batch: string[] = []
  let bytes = 0
  const flush = async () => {
    if (batch.length === 0) return
    const du = await exec.run(["du", "-sk", "--", ...batch], { cwd: worktreePath })
    if (options.requireSuccess && du.exitCode !== 0) throw new Error("Ignored-path measurement failed")
    for (const [p, kb] of parseDuKb(du.stdout)) sizes.set(p, kb)
    batch.length = 0
    bytes = 0
  }
  for (const p of paths) {
    if (p.includes("\n")) {
      const one = await exec.run(["du", "-sk", "--", p], { cwd: worktreePath })
      if (options.requireSuccess && one.exitCode !== 0) throw new Error("Ignored-path measurement failed")
      const kb = /^\s*(\d+)/.exec(one.stdout)?.[1]
      if (one.exitCode === 0 && kb) sizes.set(p, Number.parseInt(kb, 10))
      continue
    }
    if (bytes + p.length + 1 > DU_ARGV_BUDGET_BYTES) await flush()
    batch.push(p)
    bytes += p.length + 1
  }
  await flush()
  return sizes
}

export type IgnoredWorkProbe = readonly string[] | "unknown"

export interface PendingWork {
  readonly dirty: readonly string[]
  readonly ignored: IgnoredWorkProbe
}

export async function smallIgnoredPaths(
  exec: ExecHost,
  worktreePath: string,
  regenerable: readonly string[] = [],
): Promise<IgnoredWorkProbe> {
  try {
    const status = await exec.run(["git", "status", "--porcelain", "-z", "--ignored"], {
      cwd: worktreePath,
      env: READ_ONLY_GIT_ENV,
    })
    if (status.exitCode !== 0) return "unknown"
    const paths = parseIgnoredPaths(status.stdout).filter(
      (p) => !regenerable.includes(path.posix.basename(p.replace(/\/$/, ""))),
    )
    if (paths.length === 0) return []

    const sizes = await duKb(exec, worktreePath, paths)
    return paths.filter((p) => {
      const kb = sizes.get(p)
      return kb !== undefined && kb <= MAX_IGNORED_ENTRY_KB
    })
  } catch {
    return "unknown"
  }
}
