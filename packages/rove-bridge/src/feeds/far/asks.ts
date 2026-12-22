import type { RemoteAsks } from "@sma1lboy/rove-client/machines/hub.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { AttentionRow, GateRow } from "../../transport/protocol.ts"
import { gateRows } from "../gates.ts"
import { attentionRows } from "../task-rows.ts"

export function farAsks(
  asks: ReadonlyMap<string, RemoteAsks> | undefined,
  tasks: readonly SerializedTask[],
): { readonly attention: readonly AttentionRow[]; readonly gates: readonly GateRow[] } {
  const homes = new Map(tasks.map((task) => [task.id, task.origin?.machineId]))
  const attention: AttentionRow[] = []
  const gates: GateRow[] = []
  for (const [machine, there] of asks ?? []) {
    const here = (taskId: string | null) => taskId !== null && homes.get(taskId) === machine
    for (const row of attentionRows(there.attention, tasks))
      if (here(row.taskId))
        attention.push(
          row.gateId ? { ...row, gateId: `${row.gateId}@${machine}`, episodeKey: `${row.episodeKey}@${machine}` } : row,
        )
    for (const row of gateRows(there.gates, tasks))
      if (here(row.taskId))
        gates.push({ ...row, id: `${row.id}@${machine}`, ...(row.group ? { group: `${row.group}@${machine}` } : {}) })
  }
  return { attention, gates }
}
