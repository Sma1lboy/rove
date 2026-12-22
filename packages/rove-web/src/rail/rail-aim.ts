import type { TaskRow } from "rove-bridge/protocol"
import { everyRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { createStore } from "../store.ts"

export const railCursorTask = createStore<string | null>(null)

export function aimedTask(model: AppModel): TaskRow | null {
  const inRail = document.activeElement?.closest(".rail") != null
  const id = (inRail ? railCursorTask.get() : null) ?? model.selection.get().taskId
  return everyRow(model).find((task) => task.id === id) ?? null
}
