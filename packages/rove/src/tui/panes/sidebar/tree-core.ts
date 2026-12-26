import { compareNewest } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { descendantIds, loopsBack } from "@sma1lboy/rove-client/sidebar/tree-relations.ts"
import { isSharedChild } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import { type SidebarGroup, type SidebarGroupInput, buildSidebarGroups } from "./project-groups"
import { RECENT_ROW_ID } from "./tree-ids"

export { filterTreeRows } from "./tree-search"
export {
  RECENT_ROW_ID,
  SCRATCH_SECTION_ID,
  parseRowId,
  tabRowId,
} from "./tree-ids"
export { rowLiveBranchPath, worktreeRowLabel } from "@sma1lboy/rove-client/sidebar/tree-labels.ts"

export { ownerProjectKey, projectKeysOf } from "./project-groups"

export interface TreeTab {
  readonly id: string
  readonly label: string
  readonly title?: string
  readonly active?: boolean
  readonly engine?: boolean
  readonly liveVendor?: VendorId | null
}

export interface RemoteMark {
  readonly host: string
  readonly state: MachineRowState
  readonly version?: string
}

export type TreeRow =
  | {
      readonly kind: "project"
      readonly id: string
      readonly repo: string
      readonly label: string
      readonly connector?: string
      readonly machineId: string
      readonly depth: number
    }
  | {
      readonly kind: "worktree"
      readonly id: string
      readonly task: Task
      readonly depth: number
      readonly level?: number
      readonly fold?: TreeFold
      readonly remote?: RemoteMark
    }
  | { readonly kind: "recent"; readonly id: typeof RECENT_ROW_ID; readonly task: Task; readonly depth: number }

export type MachineRowState = "connecting" | "online" | "offline" | "unsupported" | "mismatch"

export function withRecentRow(rows: readonly TreeRow[], recent: Task | null): TreeRow[] {
  if (!recent) return [...rows]
  return [{ kind: "recent", id: RECENT_ROW_ID, task: recent, depth: 1 }, ...rows]
}

export const MAX_TREE_DEPTH = 3

export const AUTO_FOLD_CHILDREN = 5

export interface TreeFold {
  readonly count: number
  readonly collapsed: boolean
  readonly descendantIds: readonly string[]
}

export type ChildMarker = "shared" | "worktree"

export function childMarkerOf(task: Task): ChildMarker | null {
  if (task.parentTaskId === undefined) return null
  return isSharedChild(task) ? "shared" : "worktree"
}

export interface TreeInput extends SidebarGroupInput {
  readonly collapsedTasks?: ReadonlySet<string>
  readonly openedTasks?: ReadonlySet<string>
  readonly selectedTaskId?: string
}

export interface TreeRowsInput {
  readonly collapsedProjects?: ReadonlySet<string>
  readonly needsYou?: ReadonlySet<string>
  readonly groups: readonly SidebarGroup[]
  readonly collapsedTasks?: ReadonlySet<string>
  readonly openedTasks?: ReadonlySet<string>
  readonly selectedTaskId?: string
}

interface ChildIndex {
  readonly children: ReadonlyMap<string, readonly Task[]>
  readonly nested: ReadonlySet<string>
}

function indexChildren(groups: readonly SidebarGroup[]): ChildIndex {
  const byId = new Map<string, Task>()
  for (const group of groups) for (const task of group.tasks) byId.set(task.id, task)
  const children = new Map<string, Task[]>()
  const nested = new Set<string>()
  for (const task of byId.values()) {
    const parent = task.parentTaskId
    if (parent === undefined || !byId.has(parent) || loopsBack(task, byId)) continue
    nested.add(task.id)
    const siblings = children.get(parent)
    if (siblings) siblings.push(task)
    else children.set(parent, [task])
  }
  if (groups.some((group) => group.childrenByCreated)) for (const kids of children.values()) kids.sort(compareChildren)
  return { children, nested }
}

function compareChildren(a: Task, b: Task): number {
  return (
    Number(b.pinned === true) - Number(a.pinned === true) ||
    Number(runsBot(b.connector)) - Number(runsBot(a.connector)) ||
    compareNewest(b, a)
  )
}

interface PushContext extends ChildIndex {
  readonly collapsed: ReadonlySet<string> | undefined
  readonly opened: ReadonlySet<string> | undefined
  readonly selectedId: string | undefined
}

function isFolded(id: string, childCount: number, descendants: readonly string[], ctx: PushContext): boolean {
  if (ctx.collapsed?.has(id)) return true
  if (ctx.opened?.has(id) || childCount <= AUTO_FOLD_CHILDREN) return false
  return ctx.selectedId === undefined || !descendants.includes(ctx.selectedId)
}

function pushTask(rows: TreeRow[], task: Task, generation: number, ctx: PushContext): void {
  const kids = ctx.children.get(task.id)
  const ids = kids ? descendantIds(ctx.children, task.id) : []
  const collapsed = kids !== undefined && ctx.collapsed !== undefined && isFolded(task.id, kids.length, ids, ctx)
  const level = generation + 1
  rows.push({
    kind: "worktree",
    id: task.id,
    task,
    depth: Math.min(level, MAX_TREE_DEPTH),
    ...(level > MAX_TREE_DEPTH ? { level } : {}),
    ...(kids ? { fold: { count: ids.length, collapsed, descendantIds: ids } } : {}),
  })
  if (collapsed || !kids) return
  for (const child of kids) pushTask(rows, child, generation + 1, ctx)
}

export function buildRowsFromGroups(input: TreeRowsInput): TreeRow[] {
  const ctx: PushContext = {
    ...indexChildren(input.groups),
    collapsed: input.collapsedTasks,
    opened: input.openedTasks,
    selectedId: input.selectedTaskId,
  }
  const rows: TreeRow[] = []
  for (const group of input.groups) {
    const top = group.tasks.filter((task) => !ctx.nested.has(task.id))
    if (top.length === 0) continue
    rows.push({
      kind: "project",
      id: group.key,
      repo: group.repo,
      label: group.label,
      machineId: group.machineId,
      depth: 0,
      ...(group.connector ? { connector: group.connector } : {}),
    })
    const under: TreeRow[] = []
    for (const task of top) pushTask(under, task, 0, ctx)
    const waits = (id: string) => input.needsYou?.has(id) === true
    rows.push(
      ...(input.collapsedProjects?.has(group.key)
        ? under.filter((row) => row.kind === "worktree" && [row.id, ...(row.fold?.descendantIds ?? [])].some(waits))
        : under),
    )
  }
  return rows
}

export function buildTreeRows(input: TreeInput): TreeRow[] {
  return buildRowsFromGroups({
    groups: buildSidebarGroups(input),
    collapsedTasks: input.collapsedTasks,
    openedTasks: input.openedTasks,
    selectedTaskId: input.selectedTaskId,
  })
}

export function treeFlatIds(rows: readonly TreeRow[]): string[] {
  const ids: string[] = []
  for (const row of rows) {
    if (row.kind !== "project") ids.push(row.id)
  }
  return ids
}

export { tabRowActivity } from "./tab-row-activity"
