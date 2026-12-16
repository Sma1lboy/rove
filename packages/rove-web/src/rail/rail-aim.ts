import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../model.ts"
import { createStore } from "../store.ts"

export const railCursorTask = createStore<string | null>(null)

export function aimedTask(model: AppModel): TaskRow | null {
  const inRail = document.activeElement?.closest(".rail") != null
  const id = (inRail ? railCursorTask.get() : null) ?? model.selection.get().taskId
  return model.tasks.get()?.tasks.find((task) => task.id === id) ?? null
}
