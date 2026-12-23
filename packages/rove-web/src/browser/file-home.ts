import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"

export interface FileHome {
  readonly task: TaskRow
  readonly rel: string
}

export function fileHome(path: string, tasks: readonly TaskRow[], here?: string): FileHome | null {
  const under = (task: TaskRow) => {
    const root = (task.workspace ?? task.repo).replace(/\/$/, "")
    return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : null
  }
  const current = tasks.find((task) => task.id === here)
  const rel = current && under(current)
  if (current && rel) return { task: current, rel }
  let best: FileHome | null = null
  for (const task of tasks) {
    if (current && task.machine?.id !== current.machine?.id) continue
    const rel = under(task)
    if (rel && (!best || rel.length < best.rel.length)) best = { task, rel }
  }
  return best
}

export function fileReader(
  taskId: string,
  path: string,
  tasks: readonly TaskRow[],
): { readonly taskId: string; readonly path: string } {
  if (!path.startsWith("/")) return { taskId, path }
  const home = fileHome(path, tasks, taskId)
  return home ? { taskId: home.task.id, path: home.rel } : { taskId, path }
}

export function useFileReader(model: AppModel, taskId: string, path: string | null) {
  const rows = useStore(model.tasks)
  if (path === null) return null
  if (!rows && path.startsWith("/")) return undefined
  return fileReader(taskId, path, rows?.tasks ?? [])
}
