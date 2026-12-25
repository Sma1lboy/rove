import type { AppModel } from "../model.ts"
import { notePlace } from "../rail/phone-return.ts"
import { isNarrow, settleReturn } from "../shell/layout.ts"
import { narrowView } from "./panel-layout.ts"
import { keptPanel, onPanelsChange } from "./panel-state.ts"

export function followPhonePlace(model: AppModel): () => void {
  const keep = () => {
    const { taskId, tabId } = model.selection.get()
    if (taskId && isNarrow()) notePlace({ taskId, tabId, view: narrowView.get(), panel: keptPanel(taskId) })
  }
  const settle = () => {
    if (!model.hasLiveTasks()) return
    offTasks()
    settleReturn([...(model.tasks.get()?.tasks ?? []), ...model.remote.get()])
  }
  const offs = [model.selection.subscribe(keep), narrowView.subscribe(keep), onPanelsChange(keep)]
  const offTasks = model.tasks.subscribe(settle)
  settle()
  return () => {
    offTasks()
    for (const off of offs) off()
  }
}
