import type { SpaceSession, SpaceSessionScope } from "@sma1lboy/rove-mod-sdk/contract"
import { samePath } from "../../path-identity.ts"
import type { DaemonTask } from "../contracts/contracts.ts"
import type { TaskStatus } from "../tasks/row-status.ts"

const CHECKS = ["passing", "failing", "pending"] as const

function prOf({ prStatus: pr }: Pick<DaemonTask, "prStatus">): Pick<SpaceSession, "pr"> {
  if (pr?.number === undefined) return {}
  const checks = CHECKS.find((state) => state === pr.checkState)
  return { pr: { number: pr.number, state: pr.lifecycle, ...(checks ? { checks } : {}) } }
}

export function sessionsInScope(
  scope: SpaceSessionScope,
  tasks: readonly DaemonTask[],
  statuses: Readonly<Record<string, TaskStatus>>,
  own: ReadonlySet<string>,
): SpaceSession[] {
  const seen = (task: DaemonTask): boolean => {
    if (scope === "own") return own.has(task.id)
    return scope === "all" || samePath(task.repo, scope.slice("repo:".length))
  }
  return tasks
    .filter((task) => !task.archived && !task.worktreeOnly && seen(task))
    .map((task) => {
      const status = statuses[task.id]?.task.kind ?? "idle"
      return {
        id: task.id,
        title: task.title,
        status,
        working: status === "running" || status === "busy",
        ...prOf(task),
      }
    })
}
