import type { GateRow, TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"

const QUIET: ReadonlySet<string | undefined> = new Set([undefined, "idle", "unseen"])
const drawn = new WeakMap<TaskRow, TaskRow>()

export function withOpenAsks(tasks: readonly TaskRow[], gates: readonly GateRow[] | undefined): readonly TaskRow[] {
  const askedAt = new Map<string, number>()
  for (const gate of gates ?? []) {
    if (gate.status !== "open" || gate.held) continue
    const at = Date.parse(gate.createdAt) || 0
    if (at >= (askedAt.get(gate.taskId) ?? -1)) askedAt.set(gate.taskId, at)
  }
  if (askedAt.size === 0) return tasks
  let changed = false
  const out = tasks.map((task) => {
    const since = askedAt.get(task.id)
    if (since === undefined || isBot(task) || !QUIET.has(task.rowStatus?.kind)) return task
    changed = true
    const kept = drawn.get(task)
    if (kept?.rowStatus?.since === since) return kept
    const waiting: TaskRow = { ...task, rowStatus: { kind: "needs-input", since } }
    drawn.set(task, waiting)
    return waiting
  })
  return changed ? out : tasks
}
