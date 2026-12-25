export interface FamilyRow {
  readonly id: string
  readonly status?: string
  readonly rowStatus?: { readonly kind: string; readonly reason?: string }
  readonly archived?: boolean
  readonly deleting?: boolean
  readonly parentTaskId?: string
  readonly dispatcherTaskId?: string
}

export interface FamilyGate {
  readonly taskId: string
  readonly status: string
}

interface FamilyTask {
  readonly id: string
  readonly status?: string
  readonly archived?: boolean
  readonly deletion?: { readonly phase: string }
  readonly parentTaskId?: string
  readonly dispatcher?: { readonly taskId?: string }
}

export const familyRow = (task: FamilyTask, rowStatus: FamilyRow["rowStatus"]): FamilyRow => ({
  id: task.id,
  status: task.status,
  rowStatus,
  archived: task.archived === true,
  deleting: task.deletion?.phase === "queued" || task.deletion?.phase === "running",
  ...(task.parentTaskId ? { parentTaskId: task.parentTaskId } : {}),
  ...(task.dispatcher?.taskId ? { dispatcherTaskId: task.dispatcher.taskId } : {}),
})

export function botFamily<T extends FamilyRow>(bot: FamilyRow, tasks: readonly T[]): T[] {
  const ids = new Set([bot.id])
  const out: T[] = []
  for (let grew = true; grew; ) {
    grew = false
    for (const task of tasks) {
      if (ids.has(task.id)) continue
      const fromParent = task.parentTaskId !== undefined && ids.has(task.parentTaskId)
      const fromDispatcher = task.dispatcherTaskId !== undefined && ids.has(task.dispatcherTaskId)
      if (!fromParent && !fromDispatcher) continue
      ids.add(task.id)
      out.push(task)
      grew = true
    }
  }
  return out
}

export function isLivingWorker(row: FamilyRow): boolean {
  if (row.archived || row.deleting) return false
  return row.status !== "done" && row.status !== "canceled"
}

export const isWorkerError = (row: FamilyRow): boolean => row.rowStatus?.kind === "attention" || row.status === "error"

export const isWorkerWaiting = (row: FamilyRow): boolean => row.rowStatus?.kind === "needs-input"

const isRunning = (row: FamilyRow): boolean =>
  row.rowStatus?.kind === "running" || (row.rowStatus?.kind === "busy" && row.rowStatus.reason !== "deleting")

export function openAsks<G extends FamilyGate>(
  bot: FamilyRow,
  tasks: readonly FamilyRow[],
  gates: readonly G[] | undefined,
): G[] {
  const ids = new Set([bot.id, ...botFamily(bot, tasks).map((row) => row.id)])
  return (gates ?? []).filter((gate) => gate.status === "open" && ids.has(gate.taskId))
}

export function botNeedsCount(
  bot: FamilyRow,
  tasks: readonly FamilyRow[],
  gates: readonly FamilyGate[] | undefined,
): number {
  const asks = openAsks(bot, tasks, gates)
  const asked = new Set(asks.map((gate) => gate.taskId))
  const stuck = botFamily(bot, tasks).filter(
    (row) =>
      isLivingWorker(row) && !isRunning(row) && (isWorkerError(row) || (isWorkerWaiting(row) && !asked.has(row.id))),
  )
  return asks.length + stuck.length
}
