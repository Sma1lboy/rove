import { type DaemonRpc, taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { TASK_ACTIVITY_STATES } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { repoFilter } from "../handlers/handler-helpers.ts"
import { type ActivityView, activityView, readActivityRegistry } from "../tabs/activity-view.ts"
import { TASK_STATUSES } from "../tabs/task-statuses.ts"
import { ApiError, type VerbContext, helpStep } from "../verbs/types.ts"

export interface ListFilters {
  readonly repo?: string
  readonly statuses?: ReadonlySet<string>
  readonly activities?: ReadonlySet<string>
}

export function csvOf(
  ctx: VerbContext,
  name: string,
  allowed: readonly string[],
  verb = "list",
): ReadonlySet<string> | undefined {
  const raw = ctx.args.str(name)
  if (raw === undefined) return undefined
  const values = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
  const bad = values.find((v) => !allowed.includes(v))
  if (bad !== undefined || values.length === 0) {
    throw new ApiError(`--${name} takes a comma list of ${allowed.join(", ")}`, "BAD_FLAG", helpStep(verb))
  }
  return new Set(values)
}

export function listFilters(ctx: VerbContext): ListFilters | null {
  const repo = ctx.args.path("repo")
  const statuses = csvOf(ctx, "status", TASK_STATUSES)
  const activities = csvOf(ctx, "activity", TASK_ACTIVITY_STATES)
  if (!repo && !statuses && !activities) return null
  return { repo, statuses, activities }
}

export async function filterTaskList(
  ctx: VerbContext,
  daemon: DaemonRpc,
  tasks: readonly SerializedTask[],
  filters: ListFilters,
): Promise<{
  tasks: Array<SerializedTask & { activity?: ActivityView }>
  unresolvableRepos?: readonly string[]
}> {
  const isLocal = (t: SerializedTask) => !t.origin || t.origin.machineId === "local"
  const repo = filters.repo
    ? await repoFilter(
        ctx.runtime,
        filters.repo,
        tasks.filter(isLocal).map((t) => t.repo),
      )
    : null
  const kept = tasks.filter(
    (t) => (!repo || (isLocal(t) && repo.matches(t.repo))) && (!filters.statuses || filters.statuses.has(t.status)),
  )
  let out: Array<SerializedTask & { activity?: ActivityView }> = kept
  if (filters.activities) {
    const wanted = filters.activities
    const registry = await readActivityRegistry(daemon)
    const local = kept.filter(isLocal)
    const views = await Promise.all(local.map((t) => activityView(registry, t)))
    out = local.flatMap((task, i) => {
      const activity = views[i]
      return activity && wanted.has(activity.state) ? [{ ...task, activity }] : []
    })
  }
  return {
    tasks: out,
    ...(repo && repo.unresolvableRepos.length > 0 ? { unresolvableRepos: repo.unresolvableRepos } : {}),
  }
}

const TASK_FIELDS = {
  id: true,
  title: true,
  repo: true,
  branch: true,
  worktreePath: true,
  kind: true,
  noProject: true,
  connector: true,
  routine: true,
  status: true,
  pinned: true,
  kept: true,
  notes: true,
  todos: true,
  archived: true,
  vendor: true,
  command: true,
  prStatus: true,
  modelEffort: true,
  model: true,
  profile: true,
  groupId: true,
  groupTitle: true,
  observedLanguage: true,
  deletion: true,
  quotaResume: true,
  scheduledStart: true,
  autoFixCi: true,
  linkedWorkItem: true,
  dispatcher: true,
  parentTaskId: true,
  sharesWorkspaceOf: true,
  workspace: true,
  cwdSubpath: true,
  ptyAlias: true,
  requireReport: true,
  worktreeOnly: true,
  worktreeRemoved: true,
  prompt: true,
  baseRef: true,
  worktreeName: true,
  gitRepo: true,
  extraRepos: true,
  sessionPrs: true,
  report: true,
  progress: true,
  origin: true,
  repoId: true,
  createdAt: true,
  updatedAt: true,
} satisfies Record<Exclude<keyof SerializedTask, "hasPrompt">, true>

export const LIST_FIELDS: readonly string[] = [...Object.keys(TASK_FIELDS), "repoCount", "activity"]

export const HEAVY_FIELDS = ["prompt", "prStatus", "sessionPrs"] as const

type TaskField = keyof SerializedTask

export const isTaskField = (name: string): name is TaskField => name in TASK_FIELDS

export const SLIM_TASK_FIELDS: readonly TaskField[] = Object.keys(TASK_FIELDS)
  .filter(isTaskField)
  .filter((name) => !(HEAVY_FIELDS as readonly string[]).includes(name))

export function promptlessTasks(daemon: Pick<DaemonRpc, "request">): Promise<SerializedTask[]> {
  return taskRows(daemon, [...SLIM_TASK_FIELDS, "prStatus", "sessionPrs"])
}

export function slimTasks<T extends object>(tasks: readonly T[]): T[] {
  return tasks.map((task) => {
    const row = { ...task } as Record<string, unknown>
    for (const field of HEAVY_FIELDS) delete row[field]
    return row as T
  })
}

export function listFields(ctx: VerbContext): { fields: readonly string[]; unknown: readonly string[] } | undefined {
  const named = [...new Set((ctx.args.str("fields") ?? "").split(",").map((name) => name.trim()))].filter(Boolean)
  const fields = named.filter((name) => LIST_FIELDS.includes(name))
  if (fields.length === 0) return csvOf(ctx, "fields", LIST_FIELDS) && { fields, unknown: [] }
  return { fields, unknown: named.filter((name) => !fields.includes(name)) }
}

export function projectTasks<T extends object>(tasks: readonly T[], fields: readonly string[]): Partial<T>[] {
  return tasks.map((task) => {
    const row: Record<string, unknown> = {}
    for (const field of fields) if (field in task) row[field] = (task as Record<string, unknown>)[field]
    return row as Partial<T>
  })
}
