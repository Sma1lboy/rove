import type { ArchiveBlock, ArchivePreflightRow, TaskRow } from "rove-bridge/protocol"
import { chatsAsBot } from "../../bots/bots.ts"
import { t } from "../../i18n/index.ts"
import { everyRow } from "../../lib/every-row.ts"
import { subtree } from "../../lib/optimistic.ts"
import { lastReply } from "../../lib/remembered.ts"
import type { AppModel } from "../../model.ts"

export function sandboxRows(model: AppModel): readonly { alias: string; sandboxOwner?: string }[] {
  const rows = lastReply<{ machines?: { alias: string; sandbox?: boolean; sandboxOwner?: string }[] }>(
    model,
    "machines.list",
  )?.machines
  return (rows ?? []).filter((row) => row.sandbox)
}

export const WHY: Record<ArchiveBlock, () => string> = {
  working: () => t("menu.archiveWorking"),
  waiting: () => t("menu.archiveWaiting"),
  queued: () => t("menu.archiveQueued"),
  background: () => t("menu.archiveBackground"),
  unknown: () => t("menu.archiveUnread"),
}

export function busyKind(task: TaskRow, asked: ReadonlySet<string>): ArchiveBlock | undefined {
  const state = task.activity?.state
  const kind = task.rowStatus?.kind
  if (state === "permission_needed" || kind === "needs-input" || asked.has(task.id)) return "waiting"
  return state === "running" || kind === "running" || kind === "busy" ? "working" : undefined
}

export function archiveRisk(task: TaskRow) {
  const changes = task.changes
  if (!changes || "unreadable" in changes) return t("menu.archiveUnknown")
  return changes.added || changes.deleted ? t("menu.archiveDirty") : null
}

export const askedTasks = (model: AppModel): ReadonlySet<string> =>
  new Set((model.tasks.get()?.gates ?? []).filter((gate) => gate.status === "open").map((gate) => gate.taskId))

export function archivePlan(
  model: AppModel,
  picked: ReadonlySet<string>,
  checked: readonly ArchivePreflightRow[] = [],
) {
  const tasks = everyRow(model)
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const owners = new Set(sandboxRows(model).map((row) => row.sandboxOwner))
  const asked = askedTasks(model)
  const found = new Map(checked.map((row) => [row.taskId, row.blocked]))
  const blocked = new Map<string, string>()
  for (const task of tasks) {
    const busy = found.get(task.id) ?? busyKind(task, asked)
    if (task.deleting || chatsAsBot(task) || task.routine || task.machine?.stale || owners.has(task.id))
      blocked.set(task.id, t("menu.archiveSkip"))
    else if (busy) blocked.set(task.id, WHY[busy]())
  }
  for (const [id, why] of [...blocked]) {
    const child = byId.get(id)?.label ?? id
    for (let up = byId.get(id)?.parentTaskId; up && !blocked.has(up); up = byId.get(up)?.parentTaskId)
      blocked.set(up, t("menu.archiveChildBusy", { child, why }))
  }
  const chosen = tasks.filter((task) => picked.has(task.id) && !blocked.has(task.id))
  const under = new Set(chosen.flatMap((task) => [...subtree(tasks, task.id)].filter((id) => id !== task.id)))
  const roots = chosen.filter((task) => !under.has(task.id))
  const going = tasks.filter((task) => under.has(task.id) || roots.includes(task))
  return { tasks, blocked, chosen, roots, going }
}

export function togglePick(tasks: readonly TaskRow[], picked: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(picked)
  if (!next.has(id)) {
    for (const child of subtree(tasks, id)) next.add(child)
    return next
  }
  for (const child of subtree(tasks, id)) next.delete(child)
  const parentOf = new Map(tasks.map((task) => [task.id, task.parentTaskId]))
  for (let up = parentOf.get(id); up; up = parentOf.get(up)) next.delete(up)
  return next
}
