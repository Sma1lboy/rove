import type { TaskRow } from "rove-bridge/protocol"
import { rowsAround, useEveryRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"

export interface FileHome {
  readonly task: TaskRow
  readonly rel: string
}

const rootOf = (task: TaskRow): string => (task.workspace ?? task.repo).replace(/\/$/, "")

export function fullPath(task: TaskRow | null | undefined, path: string): string {
  const root = task ? rootOf(task) : ""
  return path.startsWith("/") || !root.startsWith("/") ? path : `${root}/${path}`
}

export function fileHome(path: string, tasks: readonly TaskRow[], here?: string): FileHome | null {
  const under = (task: TaskRow) => {
    const root = rootOf(task)
    return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : null
  }
  const current = tasks.find((task) => task.id === here)
  if (here && !current) return null
  const rel = current && under(current)
  if (current && rel) return { task: current, rel }
  if (current?.workspaceOn || current?.repo.startsWith("ssh://")) return null
  let best: FileHome | null = null
  for (const task of tasks) {
    if (task.machine?.id !== current?.machine?.id) continue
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
  const loaded = useStore(model.tasks) !== null
  useEveryRow(model)
  if (path === null) return null
  if (!loaded && path.startsWith("/")) return undefined
  return fileReader(taskId, path, rowsAround(model, taskId))
}
