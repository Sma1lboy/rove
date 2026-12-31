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
    const m = /^\s*(\d+)\s(.+)$/.exec(line)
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

const OVER_LIMIT_SCRIPT = `find "$@" -type f -links 1 -print0 | xargs -0 -n 256 du -k /dev/null |
awk '/^[0-9]+\\t/ { total += $1; if (total > ${MAX_IGNORED_ENTRY_KB}) { print "over"; exit } }'`

async function dirsOverLimit(exec: ExecHost, worktreePath: string, dirs: readonly string[]): Promise<string[]> {
  if (dirs.length === 0) return []
  const tooLong = dirs.reduce((bytes, dir) => bytes + dir.length + 3, 0) > DU_ARGV_BUDGET_BYTES
  if (!tooLong || dirs.length === 1) {
    const argv = ["sh", "-c", OVER_LIMIT_SCRIPT, "rove-over-limit", ...dirs.map((dir) => `./${dir}`)]
    const seen = await exec.run(argv, { cwd: worktreePath })
    if (seen.stdout.trim() !== "over") return []
    if (dirs.length === 1) return [...dirs]
  }
  const half = Math.ceil(dirs.length / 2)
  return [
    ...(await dirsOverLimit(exec, worktreePath, dirs.slice(0, half))),
    ...(await dirsOverLimit(exec, worktreePath, dirs.slice(half))),
  ]
}

export async function ignoredKb(
  exec: ExecHost,
  worktreePath: string,
  paths: readonly string[],
): Promise<Map<string, number>> {
  const dirs = paths.filter((p) => p.endsWith("/"))
  const over = new Set(await dirsOverLimit(exec, worktreePath, dirs))
  const sizes = await duKb(
    exec,
    worktreePath,
    paths.filter((p) => !over.has(p)),
  )
  for (const p of over) sizes.set(p, Number.POSITIVE_INFINITY)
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
  onLarge?: (path: string) => void,
): Promise<IgnoredWorkProbe> {
  try {
    const status = await exec.run(["git", "status", "--porcelain", "-z", "--untracked-files=normal", "--ignored"], {
      cwd: worktreePath,
      env: READ_ONLY_GIT_ENV,
    })
    if (status.exitCode !== 0) return "unknown"
    const paths = parseIgnoredPaths(status.stdout).filter(
      (p) => !regenerable.includes(path.posix.basename(p.replace(/\/$/, ""))),
    )
    if (paths.length === 0) return []

    const sizes = await ignoredKb(exec, worktreePath, paths)
    return paths.filter((p) => {
      const large = (sizes.get(p) ?? 0) > MAX_IGNORED_ENTRY_KB
      if (large) onLarge?.(p)
      return !large
    })
  } catch {
    return "unknown"
  }
}
