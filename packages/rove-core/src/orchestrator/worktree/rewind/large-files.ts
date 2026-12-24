import type { ExecResult } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type { LargeFiles } from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { type NamedStep, type RewindGit, entriesAt, hashFiles, must } from "./git-read.ts"

const LARGE_FILE = 8 * 1024 * 1024
const SNAPSHOT_TOTAL = 200 * 1024 * 1024
const NAMED = 20

export interface SizedFile {
  readonly path: string
  readonly size: number
}

const SIZES = `if stat -c %s . >/dev/null 2>&1; then set -- "$@" -c '%s %n//'; else set -- "$@" -f '%z %N//'; fi
kind=$1; shift
git ls-files $kind --exclude-standard -z | xargs -0 stat "$@" -- 2>/dev/null || :`

export const sizeSteps = (g: RewindGit, indexPath: string): NamedStep[] =>
  ["-o", "-m"].map((kind) => ({
    what: "looking at file sizes",
    run: (exec) => exec.run(["sh", "-c", SIZES, "sh", kind], { cwd: g.cwd, env: { GIT_INDEX_FILE: indexPath } }),
  }))

function sizesIn(out: ExecResult | undefined): SizedFile[] {
  if (out) must(out, "looking at file sizes")
  return (out?.stdout ?? "").split("//\n").flatMap((row) => {
    const [, size, path = ""] = /^(\d+) ([\s\S]*)$/.exec(row) ?? []
    return size && path ? [{ path, size: Number(size) }] : []
  })
}

const sum = (files: readonly SizedFile[]): number => files.reduce((total, file) => total + file.size, 0)

function overBudget(files: readonly SizedFile[], budget: number): SizedFile[] {
  let total = sum(files)
  const out: SizedFile[] = []
  for (const file of [...files].sort((a, b) => b.size - a.size || (a.path < b.path ? -1 : 1))) {
    if (total <= budget) break
    total -= file.size
    out.push(file)
  }
  return out
}

export function pickLarge(untracked: readonly SizedFile[], changed: readonly SizedFile[]): string[] {
  const tracked = overBudget(changed, SNAPSHOT_TOTAL)
  const left = SNAPSHOT_TOTAL - (sum(changed) - sum(tracked))
  const fits = untracked.filter((file) => file.size <= LARGE_FILE)
  const large = untracked.filter((file) => file.size > LARGE_FILE)
  return [...tracked, ...large, ...overBudget(fits, left)].map((file) => file.path).sort()
}

async function savedAs(g: RewindGit, tree: string, paths: readonly string[]): Promise<Set<string>> {
  const then = await entriesAt(g, tree, paths)
  const same = paths.filter((path) => then.has(path))
  const now = await hashFiles(g, same)
  return new Set(same.filter((path, i) => then.get(path)?.sha === now[i]))
}

export interface FoundLarge {
  readonly untracked: readonly string[]
  readonly large: readonly string[]
}

export async function findLarge(
  g: RewindGit,
  indexPath: string,
  savedIn?: string,
  seen: readonly ExecResult[] = [],
): Promise<FoundLarge> {
  const found = seen.length > 0 ? seen : await Promise.all(sizeSteps(g, indexPath).map((step) => step.run(g.exec)))
  const [fresh = [], changed = []] = found.map(sizesIn)
  const untracked = fresh.map((file) => file.path)
  const large = pickLarge(fresh, changed)
  if (!savedIn || large.length === 0) return { untracked, large }
  const saved = await savedAs(g, savedIn, large)
  return { untracked, large: large.filter((path) => !saved.has(path)) }
}

export const summary = (paths: readonly string[]): LargeFiles | undefined =>
  paths.length > 0 ? { count: paths.length, names: paths.slice(0, NAMED) } : undefined

export function bothSides(now: LargeFiles | undefined, then: LargeFiles | undefined): LargeFiles | undefined {
  const names = [...new Set([...(now?.names ?? []), ...(then?.names ?? [])])].sort()
  const count = Math.max(names.length, now?.count ?? 0, then?.count ?? 0)
  return count > 0 ? { count, names: names.slice(0, NAMED) } : undefined
}

export const largeMark = ({ count, names }: LargeFiles): string =>
  `large=${count}:${names.map(encodeURIComponent).join(",")}`

export function readLargeMark(mark: string): LargeFiles | undefined {
  const [count = "", names = ""] = mark.split(":")
  try {
    return Number(count) > 0 ? { count: Number(count), names: names.split(",").map(decodeURIComponent) } : undefined
  } catch {
    return undefined
  }
}
