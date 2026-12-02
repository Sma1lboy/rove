import type { AppModel } from "./model.ts"
import { railGroup, setRailGroup } from "./rail-group.ts"
import { railSort, setRailSort } from "./rail-sort.ts"
import { clearWorkspaceViews, railViews } from "./rail-views.ts"
import type { NavRow } from "./rail.ts"
import { createStore } from "./store.ts"
import { tc } from "./tui-copy.ts"
import { toast } from "./ui.ts"

export const moveMode = createStore(false)

export function setMoveMode(on: boolean): void {
  const views = Object.values(railViews.get())
  const custom = views.some((view) => (view.sort ?? "default") !== "default" || view.group === "state")
  if (on && (railSort.get() !== "default" || railGroup.get() !== "project" || custom)) {
    setRailSort("default")
    setRailGroup("project")
    clearWorkspaceViews()
    toast(tc("tasks", "sort.reorderSwitched"))
  }
  moveMode.set(on)
}

type Movable = Extract<NavRow, { kind: "task" }>

export async function moveRow(model: AppModel, row: Movable, delta: -1 | 1): Promise<void> {
  const direction = delta < 0 ? "up" : "down"
  try {
    await model.client.request("task.move", { taskId: row.task.id, direction })
  } catch (err) {
    toast(tc("tasks", "toast.moveFailed", { error: err instanceof Error ? err.message : String(err) }), "error")
  }
}

export async function moveTaskBy(model: AppModel, taskId: string, steps: number): Promise<void> {
  const direction = steps < 0 ? "up" : "down"
  try {
    for (let i = 0; i < Math.abs(steps); i++) await model.client.request("task.move", { taskId, direction })
  } catch (err) {
    toast(tc("tasks", "toast.moveFailed", { error: err instanceof Error ? err.message : String(err) }), "error")
  }
}
