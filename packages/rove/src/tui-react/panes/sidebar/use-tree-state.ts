import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { TaskSortMode } from "@sma1lboy/rove-client/sidebar/groups.ts"
import type { TabsSnapshotKv } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { useCallback, useMemo, useRef, useState } from "react"
import { currentBranch } from "../../../tui/panes/sidebar/git-head"
import { type MachineLayerEntry, applyMachineLayer } from "../../../tui/panes/sidebar/machine-layer"
import {
  type TreeRow,
  buildRowsFromGroups,
  filterTreeRows,
  rowLiveBranchPath,
  treeFlatIds,
  withRecentRow,
} from "../../../tui/panes/sidebar/tree-core"
import type { KVContext } from "../../context/kv"
import { useNeedsYou } from "./fold-summary"
import { useSidebarGroups } from "./use-sidebar-groups"

export interface TreeStateOpts {
  readonly tasks: readonly Task[]
  readonly kv: FoldKv | null
  readonly selectedTaskId: string | null
  readonly query?: string
  readonly recentTask?: Task | null
  readonly sortMode?: TaskSortMode
  readonly engineState?: ReadonlyMap<string, TaskEngineState>
  readonly branchTick?: number
  readonly machines?: readonly MachineLayerEntry[]
}

export const COLLAPSED_TASKS_KEY = "sidebar.collapsedTasks"
export const OPENED_TASKS_KEY = "sidebar.openedTasks"

const COLLAPSED_PROJECTS_KEY = "sidebar.collapsedProjects"

interface Folds {
  readonly collapsed: ReadonlySet<string>
  readonly opened: ReadonlySet<string>
}

type FoldKv = TabsSnapshotKv & Pick<KVContext, "update">

function idsOf(stored: unknown): Set<string> {
  return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [])
}

function readIds(kv: FoldKv | null, key: string): ReadonlySet<string> {
  return idsOf(kv?.store[key])
}

function persistId(kv: FoldKv | null, key: string, id: string, present: boolean): void {
  kv?.update(key, (current) => {
    const ids = idsOf(current)
    if (present) ids.add(id)
    else ids.delete(id)
    return [...ids]
  })
}

const EMPTY_MACHINES: readonly MachineLayerEntry[] = []

export interface TreeState {
  readonly rows: readonly TreeRow[]
  readonly flatIds: readonly string[]
  readonly totalCount: number
  readonly activeRowId: string | null
  readonly searching: boolean
  readonly collapsedProjects: ReadonlySet<string>
  readonly toggleProject: (id: string) => void
  readonly toggleTaskFold: (taskId: string) => void
}

export function useTreeState(opts: TreeStateOpts): TreeState {
  const { tasks, kv, selectedTaskId } = opts
  const query = opts.query ?? ""
  const searching = opts.query !== undefined
  const [collapsedProjects, setCollapsedProjects] = useState(() => readIds(kv, COLLAPSED_PROJECTS_KEY))
  const toggleProject = (id: string): void => {
    const next = new Set(collapsedProjects)
    const folding = !next.delete(id)
    if (folding) next.add(id)
    setCollapsedProjects(next)
    persistId(kv, COLLAPSED_PROJECTS_KEY, id, folding)
  }

  const [folds, setFolds] = useState<Folds>(() => ({
    collapsed: readIds(kv, COLLAPSED_TASKS_KEY),
    opened: readIds(kv, OPENED_TASKS_KEY),
  }))
  const foldsRef = useRef(folds)
  const rowsRef = useRef<readonly TreeRow[]>([])
  const toggleTaskFold = useCallback(
    (taskId: string): void => {
      const row = rowsRef.current.find((candidate) => candidate.kind === "worktree" && candidate.id === taskId)
      const wasFolded = row?.kind === "worktree" && row.fold?.collapsed === true
      const collapsed = new Set(foldsRef.current.collapsed)
      const opened = new Set(foldsRef.current.opened)
      if (wasFolded) {
        collapsed.delete(taskId)
        opened.add(taskId)
      } else {
        opened.delete(taskId)
        collapsed.add(taskId)
      }
      const next = { collapsed, opened }
      foldsRef.current = next
      setFolds(next)
      persistId(kv, COLLAPSED_TASKS_KEY, taskId, !wasFolded)
      persistId(kv, OPENED_TASKS_KEY, taskId, wasFolded)
    },
    [kv],
  )

  const { groups } = useSidebarGroups({
    tasks,
    kv,
    sortMode: opts.sortMode,
    engineState: opts.engineState,
  })

  const recentTask = opts.recentTask ?? null
  const machines = opts.machines ?? EMPTY_MACHINES
  const needsYou = useNeedsYou(!searching && collapsedProjects.size > 0)
  const { rows, totalCount } = useMemo(() => {
    const all = buildRowsFromGroups({
      groups,
      collapsedProjects: searching ? undefined : collapsedProjects,
      needsYou,
      collapsedTasks: searching ? undefined : folds.collapsed,
      openedTasks: folds.opened,
      selectedTaskId: selectedTaskId ?? undefined,
    })
    const total = treeFlatIds(all).length
    void opts.branchTick
    const liveBranch = (task: Task): string => {
      const path = rowLiveBranchPath(task)
      return path ? currentBranch(path) : ""
    }
    return {
      rows: applyMachineLayer(
        searching ? filterTreeRows(all, query, liveBranch) : withRecentRow(all, recentTask),
        machines,
      ),
      totalCount: total,
    }
  }, [
    groups,
    collapsedProjects,
    needsYou,
    searching,
    query,
    recentTask,
    folds,
    selectedTaskId,
    machines,
    opts.branchTick,
  ])
  rowsRef.current = rows
  const flatIds = useMemo(() => treeFlatIds(rows), [rows])

  const activeRowId = selectedTaskId

  return {
    rows,
    flatIds,
    totalCount,
    activeRowId,
    searching,
    collapsedProjects,
    toggleProject,
    toggleTaskFold,
  }
}
