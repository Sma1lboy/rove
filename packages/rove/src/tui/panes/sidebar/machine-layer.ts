import type { MachineRowState, RemoteMark, TreeRow } from "./tree-core"

export interface MachineLayerEntry {
  readonly alias: string
  readonly hostLabel: string
  readonly state: MachineRowState
  readonly version?: string
}

export function machineStateKey(state: MachineRowState): string | null {
  switch (state) {
    case "online":
      return null
    case "connecting":
      return "tasks.machine.connecting"
    case "unsupported":
      return "tasks.machine.unsupported"
    case "mismatch":
      return "tasks.machine.mismatch"
    default:
      return "tasks.machine.offline"
  }
}

export function remoteRowCaption(
  mark: RemoteMark,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  const where = t("tasks.machine.runsOn", { host: mark.host })
  const word = machineStateKey(mark.state)
  if (word) return `${where} · ${t(word)}`
  return mark.version ? `${where} · v${mark.version}` : where
}

export function remoteMarkLive(mark: RemoteMark): boolean {
  return mark.state === "online"
}

export function applyMachineLayer(
  rows: readonly TreeRow[],
  machines: readonly MachineLayerEntry[],
): readonly TreeRow[] {
  if (machines.length === 0) return rows
  const byAlias = new Map(machines.map((entry) => [entry.alias, entry]))
  const kept: TreeRow[] = []
  let header = -1
  let dropped = false
  const closeHeader = (): void => {
    if (header >= 0 && dropped && header === kept.length - 1) kept.pop()
  }
  for (const row of rows) {
    if (row.kind === "project") {
      closeHeader()
      header = kept.length
      dropped = false
      kept.push(row)
      continue
    }
    if (row.kind === "recent") {
      kept.push(row)
      continue
    }
    const origin = row.task.origin?.machineId ?? "local"
    const alias = origin === "local" ? row.task.workspace?.machine : origin
    const entry = alias ? byAlias.get(alias) : undefined
    if (!alias || !entry) {
      if (origin === "local") kept.push(row)
      else dropped = true
      continue
    }
    kept.push({
      ...row,
      remote: {
        host: entry.hostLabel || row.task.origin?.hostLabel || alias,
        state: entry.state,
        ...(entry.version ? { version: entry.version } : {}),
      },
    })
  }
  closeHeader()
  return kept
}
