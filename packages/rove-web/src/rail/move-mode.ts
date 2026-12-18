import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import type { AppModel } from "../model.ts"
import { tc } from "../shell/tui-copy.ts"
import { createStore } from "../store.ts"
import { toast } from "../ui.ts"
import { railGroup, setRailGroup } from "./rail-group.ts"
import { railSort, setRailSort } from "./rail-sort.ts"
import { clearWorkspaceViews, railViews } from "./rail-views.ts"
import type { NavRow } from "./rail.ts"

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

export function toggleMoveMode(): void {
  setMoveMode(!moveMode.get())
  document.querySelector<HTMLElement>(".rail")?.focus()
}

type Movable = Extract<NavRow, { kind: "task" }>

export async function moveBot(model: AppModel, bot: TaskRow, to: TaskRow, side: "before" | "after"): Promise<boolean> {
  try {
    await model.client.request("project.move", { repo: bot.repo, target: to.repo, side })
    return true
  } catch (err) {
    toast(tc("tasks", "toast.moveFailed", { error: err instanceof Error ? err.message : String(err) }), "error")
    return false
  }
}

export async function moveRow(model: AppModel, row: Movable, delta: -1 | 1): Promise<void> {
  if (isBot(row.task)) {
    const bots = (model.tasks.get()?.tasks ?? [])
      .filter(isBot)
      .sort((a, b) => (a.order ?? a.rank) - (b.order ?? b.rank))
    const next = bots[bots.findIndex((bot) => bot.id === row.task.id) + delta]
    if (next) await moveBot(model, row.task, next, delta < 0 ? "before" : "after")
    return
  }
  const direction = delta < 0 ? "up" : "down"
  try {
    await model.client.request("task.move", { taskId: row.task.id, direction })
  } catch (err) {
    toast(tc("tasks", "toast.moveFailed", { error: err instanceof Error ? err.message : String(err) }), "error")
  }
}

export async function moveTaskBy(model: AppModel, taskId: string, steps: number): Promise<boolean> {
  const direction = steps < 0 ? "up" : "down"
  try {
    for (let i = 0; i < Math.abs(steps); i++) await model.client.request("task.move", { taskId, direction })
    return true
  } catch (err) {
    toast(tc("tasks", "toast.moveFailed", { error: err instanceof Error ? err.message : String(err) }), "error")
    return false
  }
}
