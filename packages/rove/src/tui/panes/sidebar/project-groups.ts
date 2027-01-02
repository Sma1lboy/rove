import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import {
  type ProjectKeyOf,
  type TaskSortMode,
  compareName,
  compareNewest,
  isNoProjectTask,
  nameCollator,
  sidebarProjectKeyOfTask,
  sidebarProjectKeyResolver,
} from "@sma1lboy/rove-client/sidebar/groups.ts"
import { mergedProjectLabel } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import { isUnlistedCheckout } from "@sma1lboy/rove-core/lib/pure/worktree-only.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import { workspaceBackendId } from "@sma1lboy/rove-daemon/workspace.ts"
import { compareTaskGroup } from "./task-group-view"
import { SCRATCH_SECTION_ID } from "./tree-ids"

const UNGROUPED_SECTION_LABEL = "Ungrouped"

export interface SidebarGroup {
  readonly key: string
  readonly repo: string
  readonly label: string
  readonly machineId: string
  readonly tasks: readonly Task[]
  readonly connector?: string
  readonly childrenByCreated?: true
}

export interface SidebarGroupInput {
  readonly tasks: readonly Task[]
  readonly tabsByTask: ReadonlyMap<string, { readonly length: number }>
  readonly sortMode?: TaskSortMode
  readonly farBots?: boolean
  readonly activityOf?: (taskId: string) => TaskEngineState | undefined
}

interface ProjectEntry {
  repo: string
  repoId?: string
  machineId: string
  newest: number
  home: boolean
  tasks: Task[]
}

function isClosedDownProject(tasks: readonly Task[], tabsByTask: SidebarGroupInput["tabsByTask"]): boolean {
  const only = tasks.length === 1 ? tasks[0] : undefined
  if (!only || workspaceBackendId(only) !== "borrowed") return false
  return tabsByTask.get(only.id)?.length === 0
}

function isListed(task: Task): boolean {
  const phase = task.deletion?.phase
  return phase !== "queued" && phase !== "running" && !isUnlistedCheckout(task)
}

function isRoutineRun(task: Task): boolean {
  return task.routine !== undefined
}

function isFarBot(task: Task): boolean {
  return runsBot(task.connector) && (task.origin?.machineId ?? "local") !== "local"
}

export const BOTS_SECTION_ID = "~bots"

export function buildSidebarGroups(input: SidebarGroupInput): SidebarGroup[] {
  const tasks = input.tasks.filter(
    (task) => isListed(task) && task.archived !== true && !isRoutineRun(task) && (input.farBots || !isFarBot(task)),
  )
  const { tabsByTask } = input
  const sortMode = input.sortMode ?? "default"
  const compare =
    sortMode === "recent"
      ? compareNewest
      : sortMode === "attention"
        ? compareTaskGroup(input.activityOf ?? (() => undefined))
        : sortMode === "name"
          ? compareName
          : null

  const scratchTasks = tasks.filter(isNoProjectTask)
  const pinnedFirst = (a: Task, b: Task) =>
    Number(b.pinned === true) - Number(a.pinned === true) || (compare?.(a, b) ?? 0)
  scratchTasks.sort(pinnedFirst)

  const keyOf = sidebarProjectKeyResolver(tasks)
  const byProject = new Map<string, ProjectEntry>()
  for (const task of tasks) {
    if (isNoProjectTask(task)) continue
    const key = runsBot(task.connector) ? BOTS_SECTION_ID : keyOf(task)
    const entry = byProject.get(key) ?? {
      repo: task.repo,
      machineId: task.origin?.machineId ?? "local",
      home: false,
      newest: 0,
      tasks: [],
    }
    if (!entry.repoId && task.repoId) entry.repoId = task.repoId
    if (!entry.home && (key === BOTS_SECTION_ID || sidebarProjectKeyOfTask(task) === key)) {
      entry.repo = task.repo
      entry.machineId = task.origin?.machineId ?? "local"
      entry.home = true
    }
    if (sortMode === "recent") entry.newest = Math.max(entry.newest, Date.parse(task.createdAt) || 0)
    entry.tasks.push(task)
    byProject.set(key, entry)
  }

  const visible = [...byProject.entries()].filter(([, entry]) => !isClosedDownProject(entry.tasks, tabsByTask))
  const fixed = sortMode === "attention" ? ({ childrenByCreated: true } as const) : {}
  const connectorOf = (entry: ProjectEntry) => entry.tasks.find((task) => task.connector)?.connector
  const projects = visible.map(([, entry]) => entry).filter((entry) => !connectorOf(entry))
  if (sortMode === "recent") visible.sort(([, a], [, b]) => b.newest - a.newest)
  const groups: SidebarGroup[] = visible.map(([key, entry]) => {
    const connector = connectorOf(entry)
    return {
      key,
      repo: entry.repo,
      label: mergedProjectLabel(entry, projects),
      machineId: entry.machineId,
      tasks: entry.tasks.sort(pinnedFirst),
      ...(connector ? { connector } : {}),
      ...fixed,
    }
  })
  if (sortMode === "name") groups.sort((a, b) => nameCollator.compare(a.label, b.label))
  const connector = (group: SidebarGroup): number => Number(group.connector !== undefined)
  groups.sort((a, b) => connector(a) - connector(b))
  if (scratchTasks.length > 0) {
    groups.unshift({
      key: SCRATCH_SECTION_ID,
      repo: "",
      label: UNGROUPED_SECTION_LABEL,
      machineId: "local",
      tasks: scratchTasks,
      ...fixed,
    })
  }
  return groups
}

export function projectKeysOf(tasks: readonly Task[]): string[] {
  const keyOf = sidebarProjectKeyResolver(tasks)
  const keys: string[] = []
  const seen = new Set<string>()
  for (const task of tasks) {
    const key = ownerProjectKey(task, keyOf)
    if (key === null || seen.has(key)) continue
    seen.add(key)
    keys.push(key)
  }
  return keys
}

export function ownerProjectKey(task: Task, keyOf: ProjectKeyOf = sidebarProjectKeyOfTask): string | null {
  if (isNoProjectTask(task)) return SCRATCH_SECTION_ID
  return keyOf(task)
}
