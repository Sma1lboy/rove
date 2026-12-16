import { useEffect } from "react"
import { type AppModel, selectedRow } from "../model.ts"
import { useStore } from "../store.ts"

export function DocumentTitle({ model }: { model: AppModel }) {
  const selection = useStore(model.selection)
  const payload = useStore(model.tasks)
  const remote = useStore(model.remote)
  const task = selectedRow(payload, selection.taskId) ?? remote.find((row) => row.id === selection.taskId)
  const unread = payload?.attention.filter((row) => row.unread).length ?? 0
  const title = `${unread > 0 ? `(${unread}) ` : ""}${task ? `${task.label} - ` : ""}rove`
  useEffect(() => {
    document.title = title
  }, [title])
  return null
}
