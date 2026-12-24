import type { SerializedTask } from "../contracts/protocol.ts"
import { withoutPrompt } from "./serialize-task.ts"

export interface TaskDelta {
  readonly seq: number
  readonly upsert: readonly SerializedTask[]
  readonly remove: readonly string[]
  readonly order?: readonly string[]
}

export interface TaskListState {
  readonly tasks: SerializedTask[]
  readonly seq: number
}

export function withoutPrompts(state: TaskListState): TaskListState {
  return { ...state, tasks: state.tasks.map(withoutPrompt) }
}

function sameRow(a: SerializedTask, b: SerializedTask): boolean {
  const keys = Object.keys(a) as (keyof SerializedTask)[]
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => a[key] === b[key])
}

export class TaskDeltaTracker {
  private state: TaskListState = { tasks: [], seq: 0 }

  next(rows: readonly SerializedTask[]): { state: TaskListState; delta: TaskDelta } {
    const before = this.state.tasks
    const byId = new Map(before.map((row) => [row.id, row]))
    const upsert: SerializedTask[] = []
    const tasks = rows.map((row) => {
      const old = byId.get(row.id)
      if (old && (old === row || sameRow(old, row))) return old
      upsert.push(row)
      return row
    })
    const kept = new Set(tasks.map((row) => row.id))
    const remove = before.filter((row) => !kept.has(row.id)).map((row) => row.id)
    const moved = tasks.length !== before.length || tasks.some((row, i) => row.id !== before[i]?.id)
    const seq = this.state.seq + 1
    this.state = { tasks, seq }
    return {
      state: this.state,
      delta: { seq, upsert, remove, ...(moved ? { order: tasks.map((row) => row.id) } : {}) },
    }
  }
}

export function applyTaskDelta(rows: readonly SerializedTask[], delta: TaskDelta): SerializedTask[] | null {
  const byId = new Map(rows.map((row) => [row.id, row]))
  if (!delta.order && (delta.remove.length > 0 || delta.upsert.some((row) => !byId.has(row.id)))) return null
  for (const id of delta.remove) byId.delete(id)
  for (const row of delta.upsert) byId.set(row.id, row)
  if (!delta.order) return rows.map((row) => byId.get(row.id) ?? row)
  const next: SerializedTask[] = []
  for (const id of delta.order) {
    const row = byId.get(id)
    if (!row) return null
    next.push(row)
  }
  return next
}
