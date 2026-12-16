import type { TaskRow, TasksPayload } from "rove-bridge/protocol"

export const groups = ["blocked", "pending", "completed"] as const
type Group = (typeof groups)[number]
interface Change {
  task: TaskRow
  tab: string | null
  group: Group
  at: number
  reason: string
}

function category(state: string): Group | undefined {
  switch (state) {
    case "turn_complete":
    case "done":
      return "completed"
    case "permission_needed":
    case "decision_needed":
    case "report_missing":
      return "pending"
    case "dead":
    case "error":
    case "rate_limited":
      return "blocked"
  }
}

export function recap(payload: TasksPayload, rows: TaskRow[], previous: Set<string> | null) {
  const tasks = new Map(rows.filter((row) => !row.deleting).map((row) => [row.id, row]))
  const baseline = new Set<string>()
  const changes = new Map<string, Change>()
  function record(id: string | null, tab: string | null, reason: string, at: number) {
    const task = id && tasks.get(id)
    const group = category(reason)
    if (!task || !group || !Number.isFinite(at)) return
    const key = JSON.stringify([task.id, tab, reason, at])
    baseline.add(key)
    if (!previous || previous.has(key)) return
    const prior = changes.get(task.id)
    if (prior && (groups.indexOf(prior.group) < groups.indexOf(group) || (prior.group === group && prior.at >= at)))
      return
    changes.set(task.id, { task, tab, group, at, reason })
  }
  for (const event of payload.attention) record(event.taskId, event.tabId, event.state, event.at)
  for (const gate of payload.gates) {
    if (gate.status === "open") record(gate.taskId, gate.tabId, "decision_needed", Date.parse(gate.createdAt))
  }
  for (const task of tasks.values()) {
    if (task.status === "done") record(task.id, null, "done", 0)
    const status = task.rowStatus
    if (!status) continue
    const tab = Object.entries(task.tabStatus ?? {}).find(([, s]) => s.kind === status.kind && s.since === status.since)
    const reason =
      status.kind === "unseen" ? "turn_complete" : status.kind === "needs-input" ? "permission_needed" : status.reason
    if (reason) record(task.id, tab?.[0] ?? null, reason, status.since)
  }
  return { baseline: JSON.stringify([...baseline].sort()), changes: [...changes.values()].sort((a, b) => b.at - a.at) }
}
