import type { CheckoutUsage } from "@sma1lboy/rove-core/orchestrator/worktree/disk-usage.ts"
import { canonicalize } from "@sma1lboy/rove-core/orchestrator/worktree/paths.ts"
import { listPoolEntries } from "@sma1lboy/rove-core/orchestrator/worktree/pool.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { gitRepoOf } from "@sma1lboy/rove-daemon/task-tree.ts"
import { promptlessTasks } from "../../review/list-filter.ts"
import { F } from "../../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../../verbs/types.ts"
import { daemonOf } from "../handler-helpers.ts"

const CONCURRENCY = 4

export interface WorktreeUsageRow {
  readonly taskId: string
  readonly title: string
  readonly branch: string
  readonly archived: boolean
  readonly status: SerializedTask["status"]
  readonly updatedAt: string
  readonly prLifecycle: string | null
  readonly bytes: number | null
  readonly ignoredBytes: number | null
  readonly checkouts: readonly ({ readonly path: string } & CheckoutUsage)[]
}

export function ownedCheckouts(task: SerializedTask): string[] {
  if ((task.kind ?? "task") !== "task" || task.sharesWorkspaceOf) return []
  const primary = (task.worktreePath ?? "").trim()
  const extras = (task.extraRepos ?? []).map((r) => (r.worktreePath ?? "").trim())
  const repo = canonicalize(gitRepoOf(task))
  return [primary, ...extras].filter((p) => p.length > 0 && !samePath(canonicalize(p), repo))
}

export function sum(values: readonly (number | null)[]): number | null {
  let total = 0
  for (const v of values) {
    if (v === null) return null
    total += v
  }
  return total
}

export async function mapLimited<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

async function usageRow(ctx: VerbContext, task: SerializedTask): Promise<WorktreeUsageRow> {
  const paths = ownedCheckouts(task)
  const checkouts: ({ path: string } & CheckoutUsage)[] = []
  for (const path of paths) checkouts.push({ path, ...(await ctx.runtime.measureCheckout(path)) })
  const present = checkouts.filter((c) => c.exists !== false)
  return {
    taskId: task.id,
    title: task.title,
    branch: task.branch,
    archived: task.archived === true,
    status: task.status,
    updatedAt: task.updatedAt,
    prLifecycle: task.prStatus?.lifecycle ?? null,
    bytes: sum(present.map((c) => c.bytes)),
    ignoredBytes: sum(present.map((c) => c.ignoredBytes)),
    checkouts,
  }
}

function bySize(a: WorktreeUsageRow, b: WorktreeUsageRow): number {
  if (a.bytes === null || b.bytes === null) return a.bytes === null ? (b.bytes === null ? 0 : 1) : -1
  return b.bytes - a.bytes
}

const DAY_MS = 24 * 60 * 60 * 1000

export interface PoolUsageRow {
  readonly repo: string
  readonly path: string
  readonly createdAt: string
  readonly ready: boolean
  readonly bytes: number | null
}

export async function poolUsage(ctx: VerbContext): Promise<{ worktrees: PoolUsageRow[]; bytes: number | null }> {
  const worktrees = await mapLimited(await listPoolEntries(), CONCURRENCY, async (e) => ({
    repo: e.repo,
    path: e.path,
    createdAt: new Date(e.createdAt).toISOString(),
    ready: e.ready,
    bytes: (await ctx.runtime.measureCheckout(e.path)).bytes,
  }))
  return { worktrees, bytes: sum(worktrees.map((w) => w.bytes)) }
}

export function candidateFilter(ctx: VerbContext): ((task: SerializedTask) => boolean) | null {
  const idleDays = ctx.args.nonNegativeInt("idle-days")
  const merged = ctx.args.bool("merged")
  if (idleDays === undefined && !merged) return null
  const cutoff = idleDays === undefined ? null : Date.now() - idleDays * DAY_MS
  return (task) => {
    if (merged && task.prStatus?.lifecycle !== "merged") return false
    if (cutoff === null) return true
    const touched = Date.parse(task.updatedAt)
    return Number.isFinite(touched) && touched <= cutoff
  }
}

async function handleWorktreeUsage(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const keep = candidateFilter(ctx)
  const taskId = ctx.args.str("task-id")
  if (taskId !== undefined) {
    if (keep) throw new ApiError("--idle-days and --merged filter the full list, not --task-id", "BAD_FLAG")
    const { task } = await daemon.request<{ task: SerializedTask }>("task.get", { taskId })
    if (ownedCheckouts(task).length === 0) {
      throw new ApiError(`task ${taskId} owns no worktree`, "NO_WORKTREE", {
        hint: "a project's own checkout, a directory task and a shared child use a directory they don't own",
      })
    }
    return usageRow(ctx, task)
  }
  const tasks = await promptlessTasks(daemon)
  const owners = tasks.filter((t) => ownedCheckouts(t).length > 0 && !t.deletion && (!keep || keep(t)))
  const rows = (await mapLimited(owners, CONCURRENCY, (t) => usageRow(ctx, t))).filter((r) =>
    r.checkouts.some((c) => c.exists !== false),
  )
  rows.sort(bySize)
  return {
    tasks: rows,
    bytes: sum(rows.map((r) => r.bytes)),
    ignoredBytes: sum(rows.map((r) => r.ignoredBytes)),
    pool: await poolUsage(ctx),
  }
}

export const WORKTREE_USAGE_VERB: VerbSpec = {
  name: "worktree-usage",
  brief: "List the disk each task's worktrees use, largest first.",
  group: "worktree",
  summary:
    "Disk used by each task's own worktrees (extra repos included), largest first, archived tasks too — what `remove-worktree` would reclaim. `ignoredBytes` is the gitignored part (dependencies, build output). A project's own checkout, a directory task and a shared child are never listed; a task whose worktree is not on disk is left out. --idle-days and --merged narrow the list to cleanup candidates (both given: both must hold); totals cover only what is listed. Pre-warmed spare checkouts (`worktree.poolSize`) belong to no task and are reported apart under `pool`, never in the totals. Returns { tasks: [{ taskId, title, branch, archived, status, updatedAt, prLifecycle, bytes, ignoredBytes, checkouts: [{ path, exists, bytes, ignoredBytes }] }], bytes, ignoredBytes, pool: { worktrees: [{ repo, path, createdAt, ready, bytes }], bytes } }; with --task-id, that one row. A null size means it could not be measured, never zero.",
  flags: [
    F.taskId(false),
    {
      name: "idle-days",
      type: "uint",
      placeholder: "N",
      description: "Only tasks whose record has not changed in at least N days.",
    },
    { name: "merged", type: "bool", description: "Only tasks whose pull request Rove last saw merged." },
  ],
  handler: handleWorktreeUsage,
}
