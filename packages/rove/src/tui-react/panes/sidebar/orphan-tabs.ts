import { stripEngineStatusPrefix } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { type TreeTab, parseRowId, tabRowId } from "../../../tui/panes/sidebar/tree-core"

export interface LiveSession {
  readonly key: string
  readonly alive?: boolean
  readonly title?: string | null
  readonly pid?: number | null
  readonly restored?: boolean
}

export function orphanTabsByTask(
  sessions: readonly LiveSession[],
  registered: ReadonlySet<string>,
): Map<string, readonly TreeTab[]> {
  const byTask = new Map<string, TreeTab[]>()
  const known = new Set(registered)
  for (const session of sessions) {
    if (session.alive === false) continue
    const { taskId, tabId: rawTabId } = parseRowId(session.key)
    if (!rawTabId) continue
    const tabId = rawTabId.split("::")[0] as string
    const rowId = tabRowId(taskId, tabId)
    if (known.has(rowId)) continue
    known.add(rowId)
    const tabs = byTask.get(taskId) ?? []
    tabs.push({
      id: tabId,
      label: `⚠ ${stripEngineStatusPrefix(session.title?.trim() ?? "", null).trim() || tabId}`,
      active: tabs.length === 0,
      engine: true,
    })
    byTask.set(taskId, tabs)
  }
  return byTask
}

export function filterKnownOrphanTabs(
  tasks: readonly Task[],
  orphans: ReadonlyMap<string, readonly TreeTab[]>,
): ReadonlyMap<string, readonly TreeTab[]> {
  const taskIds = new Set<string>(tasks.map((task) => task.id))
  const known = new Map<string, readonly TreeTab[]>()
  for (const [taskId, tabs] of orphans) {
    if (taskIds.has(taskId)) known.set(taskId, tabs)
  }
  return known
}
