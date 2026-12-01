import type { TaskSortMode } from "@sma1lboy/rove-client/sidebar/groups.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { useState } from "react"
import type { KVContext } from "../../context/kv"
import { t } from "../../i18n"

export interface SidebarHostState {
  readonly sortMode: TaskSortMode
  readonly setSortMode: (next: TaskSortMode) => void
  readonly toggleSortMode: () => void
  readonly moveMode: boolean
  readonly setMoveMode: (next: boolean) => void
  readonly onLocalMergeRequest: (id: string) => void
}

const SORT_MODE_CYCLE: readonly TaskSortMode[] = ["default", "recent", "attention", "name"]

function readSortMode(stored: unknown): TaskSortMode {
  return SORT_MODE_CYCLE.find((mode) => mode === stored) ?? "recent"
}

export function useSidebarHostState(args: {
  readonly kv: KVContext
  readonly tasks: readonly Task[]
  readonly focusSidebar: () => void
  readonly notify?: (message: string) => void
}): SidebarHostState {
  const { kv, tasks, focusSidebar, notify } = args

  const [sortMode, setSortMode] = useState<TaskSortMode>(() => readSortMode(kv.get("activeSortMode")))
  const toggleSortMode = (): void => {
    const next = SORT_MODE_CYCLE[(SORT_MODE_CYCLE.indexOf(sortMode) + 1) % SORT_MODE_CYCLE.length] ?? "default"
    setSortMode(next)
    kv.set("activeSortMode", next)
  }

  const [moveMode, setMoveModeState] = useState(false)
  const setMoveMode = (next: boolean): void => {
    if (next && sortMode !== "default") {
      setSortMode("default")
      kv.set("activeSortMode", "default")
      notify?.(t("tasks.sort.reorderSwitched"))
    }
    setMoveModeState(next)
  }
  const onLocalMergeRequest = (id: string): void => {
    const task = tasks.find((row) => row.id === id)
    if (!task) return
    if (!moveMode) focusSidebar()
    setMoveMode(!moveMode)
  }

  return { sortMode, setSortMode, toggleSortMode, moveMode, setMoveMode, onLocalMergeRequest }
}
