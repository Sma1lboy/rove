import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { compareRecent } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { type TaskGroup, deriveTaskGroup, taskGroupRank } from "@sma1lboy/rove-core/lib/node/task-group.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { SidebarTone } from "./row-view"

export function taskGroupIn(task: Task, activity: TaskEngineState | undefined, now: number = Date.now()): TaskGroup {
  return deriveTaskGroup({ task, activity, tabAlive: null, now })
}

export function taskGroupLabel(group: TaskGroup): string | null {
  switch (group) {
    case "waiting-on-you":
      return t("tasks.group.waitingOnYou")
    case "landing":
      return t("tasks.group.landing")
    case "ready-for-review":
      return t("tasks.group.readyForReview")
    case "working":
      return t("tasks.group.working")
    default:
      return null
  }
}

export function taskGroupTone(group: TaskGroup): SidebarTone | "accent" | null {
  switch (group) {
    case "waiting-on-you":
      return "error"
    case "landing":
      return "success"
    case "ready-for-review":
      return "primary"
    case "working":
      return "accent"
    default:
      return null
  }
}

export function compareTaskGroup(
  activityOf: (taskId: string) => TaskEngineState | undefined,
  now: number = Date.now(),
): (a: Task, b: Task) => number {
  const rankOf = (task: Task): number => taskGroupRank(taskGroupIn(task, activityOf(task.id), now))
  return (a, b) => {
    const byGroup = rankOf(a) - rankOf(b)
    return byGroup !== 0 ? byGroup : compareRecent(a, b)
  }
}
