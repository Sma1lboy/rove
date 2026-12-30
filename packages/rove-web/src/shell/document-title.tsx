import { useEffect } from "react"
import { useStillWaiting } from "../inbox/handle-all.ts"
import { pendingCount } from "../inbox/inbox.ts"
import { type AppModel, selectedRow } from "../model.ts"
import { useStore } from "../store.ts"

export function DocumentTitle({ model }: { model: AppModel }) {
  const selection = useStore(model.selection)
  const payload = useStore(model.tasks)
  const remote = useStore(model.remote)
  const task = selectedRow(payload, selection.taskId) ?? remote.find((row) => row.id === selection.taskId)
  const pending = pendingCount(useStillWaiting(payload), useStore(model.tabs))
  const title = `${pending > 0 ? `(${pending}) ` : ""}${task ? `${task.label} - ` : ""}rove`
  useEffect(() => {
    document.title = title
  }, [title])
  return null
}
