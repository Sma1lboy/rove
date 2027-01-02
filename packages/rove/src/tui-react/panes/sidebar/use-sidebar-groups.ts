import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { TaskSortMode } from "@sma1lboy/rove-client/sidebar/groups.ts"
import type { TabsSnapshotKv } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { useMemo } from "react"
import { type SidebarGroup, buildSidebarGroups } from "../../../tui/panes/sidebar/project-groups"
import type { TreeTab } from "../../../tui/panes/sidebar/tree-core"
import { useTabsByTask } from "./use-tabs-by-task"

export interface SidebarGroupsOpts {
  readonly tasks: readonly Task[]
  readonly kv: TabsSnapshotKv | null
  readonly sortMode?: TaskSortMode
  readonly engineState?: ReadonlyMap<string, TaskEngineState>
}

export interface SidebarGroupsState {
  readonly groups: readonly SidebarGroup[]
  readonly tabsByTask: ReadonlyMap<string, readonly TreeTab[]>
}

export function useSidebarGroups(opts: SidebarGroupsOpts): SidebarGroupsState {
  const { tasks } = opts
  const tabsByTask = useTabsByTask({ tasks, kv: opts.kv })
  const sortMode = opts.sortMode ?? "default"
  const sortEngineState = sortMode === "attention" ? opts.engineState : undefined
  const farBots = opts.kv?.store["sidebar.farBots"] === true
  const groups = useMemo(() => {
    const activityOf = (taskId: string) => sortEngineState?.get(taskId)
    return buildSidebarGroups({ tasks, tabsByTask, sortMode, activityOf, farBots })
  }, [tasks, tabsByTask, sortMode, farBots, sortEngineState])
  return { groups, tabsByTask }
}
