import type { TaskRow } from "rove-bridge/protocol"
import { type AppModel, selectedRow } from "../model.ts"
import { useStore } from "../store.ts"

type Rows = Pick<AppModel, "tasks" | "remote">

export const everyRow = (model: Rows): readonly TaskRow[] => [
  ...(model.tasks.get()?.tasks ?? []),
  ...model.remote.get(),
]

export function useEveryRow(model: Rows): readonly TaskRow[] {
  useStore(model.tasks)
  useStore(model.remote)
  return everyRow(model)
}

export const rowOf = (model: Rows, taskId: string | null): TaskRow | undefined =>
  selectedRow(model.tasks.get(), taskId) ?? model.remote.get().find((row) => row.id === taskId)

export function rowsAround(model: Rows, taskId: string | null): readonly TaskRow[] {
  const rows = everyRow(model)
  const own = rowOf(model, taskId)
  return !own || rows.includes(own) ? rows : [...rows, own]
}

export function useRow(model: Rows, taskId: string | null): TaskRow | undefined {
  useStore(model.tasks)
  useStore(model.remote)
  return rowOf(model, taskId)
}
