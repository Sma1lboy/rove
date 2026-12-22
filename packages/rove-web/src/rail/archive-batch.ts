import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { everyRow } from "../lib/every-row.ts"
import { subtree } from "../lib/optimistic.ts"
import type { AppModel } from "../model.ts"
import { sandboxRows } from "../sessions/task-flows.tsx"

const live = (tabs: readonly TabRow[]) => tabs.some((tab) => tab.alive || tab.engineAlive || tab.status?.alive)

function archiveBlock(task: TaskRow, tabs: readonly TabRow[], owners: ReadonlySet<string>) {
  if (task.deleting || isBot(task) || task.routine || task.machine?.stale || owners.has(task.id))
    return t("menu.archiveSkip")
  if (
    live(tabs) ||
    Object.values(task.tabStatus ?? {}).some((tab) => tab.alive) ||
    ["running", "permission_needed"].includes(task.activity?.state ?? "") ||
    ["running", "busy", "needs-input"].includes(task.rowStatus?.kind ?? "")
  )
    return t("menu.archiveLive")
  return null
}

export function archiveRisk(task: TaskRow) {
  const changes = task.changes
  if (!changes || "unreadable" in changes) return t("menu.archiveUnknown")
  return changes.added || changes.deleted ? t("menu.archiveDirty") : null
}

export function archivePlan(model: AppModel, picked: ReadonlySet<string>) {
  const tasks = everyRow(model)
  const owners = new Set(sandboxRows(model).map((row) => row.sandboxOwner ?? ""))
  const blocked = new Map<string, string>()
  for (const task of tasks) {
    const why = archiveBlock(task, model.tabs.get()[task.id] ?? [], owners)
    if (why) blocked.set(task.id, why)
  }
  const byId = new Map(tasks.map((task) => [task.id, task]))
  for (const task of tasks) {
    if (picked.has(task.id) && !blocked.has(task.id)) continue
    let parent = task.parentTaskId
    while (parent && !blocked.has(parent)) {
      blocked.set(parent, t("menu.archiveChildren"))
      parent = byId.get(parent)?.parentTaskId
    }
  }
  const chosen = tasks.filter((task) => picked.has(task.id) && !blocked.has(task.id))
  const ids = new Set(chosen.map((task) => task.id))
  return { tasks, blocked, chosen, roots: chosen.filter((task) => !task.parentTaskId || !ids.has(task.parentTaskId)) }
}

export async function archiveBatch(model: AppModel, picked: ReadonlySet<string>) {
  const failed: string[] = []
  let count = 0
  const initial = archivePlan(model, picked)
  for (const task of initial.roots) {
    try {
      const ids = subtree(initial.tasks, task.id)
      for (const taskId of ids) {
        const { tabs } = await model.client.request<{ tabs: TabRow[] }>("task.tabs", { taskId })
        if (live(tabs)) throw new Error(t("menu.archiveLive"))
      }
      const plan = archivePlan(model, picked)
      if (!plan.roots.some((row) => row.id === task.id) || [...subtree(plan.tasks, task.id)].some((id) => !ids.has(id)))
        throw new Error(plan.blocked.get(task.id) ?? t("menu.archiveSkip"))
      await model.act("task.archive", { taskId: task.id, archived: true })
      count += ids.size
    } catch (error) {
      failed.push(`${task.label} · ${errorText(error)}`)
    }
  }
  return { count, failed }
}
