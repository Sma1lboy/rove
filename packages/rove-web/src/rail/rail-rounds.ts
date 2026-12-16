import type { TaskRow } from "rove-bridge/protocol"

const ORDINAL = /\s+#\d+\/\d+$/

const byCreated = (a: TaskRow, b: TaskRow): number =>
  (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id)

export const roundKey = (task: TaskRow): string | null =>
  task.groupId ? `${task.machine?.id ?? ""}\0${task.groupId}` : null

export function roundsAmong(siblings: readonly TaskRow[]): Map<string, TaskRow[]> {
  const rounds = new Map<string, TaskRow[]>()
  for (const task of siblings) {
    const key = roundKey(task)
    if (key === null) continue
    const members = rounds.get(key)
    if (members) members.push(task)
    else rounds.set(key, [task])
  }
  for (const [key, members] of rounds) {
    if (members.length < 2) rounds.delete(key)
    else members.sort(byCreated)
  }
  return rounds
}

export function roundTitle(members: readonly TaskRow[]): string {
  return members[0]?.groupTitle ?? (members[0]?.label ?? "").replace(ORDINAL, "")
}

export function attemptLabels(members: readonly TaskRow[]): Map<string, string> {
  const name = (task: TaskRow): string => task.engine?.name ?? task.label
  const total = new Map<string, number>()
  for (const task of members) total.set(name(task), (total.get(name(task)) ?? 0) + 1)
  const seen = new Map<string, number>()
  return new Map(
    members.map((task) => {
      const base = name(task)
      const nth = (seen.get(base) ?? 0) + 1
      seen.set(base, nth)
      return [task.id, (total.get(base) ?? 0) > 1 ? `${base} #${nth}` : base]
    }),
  )
}
