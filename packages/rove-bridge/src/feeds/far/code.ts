import { readRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { CodeHome } from "../../ops/types.ts"
import { BridgeError, type TaskRow } from "../../transport/protocol.ts"

export function codeHome(task: SerializedTask | undefined): CodeHome | undefined {
  if (task?.workspace?.backend !== "remote") return undefined
  const link = task.worktreePath ? readRemoteWorkspace(task.worktreePath) : null
  if (!link)
    throw new BridgeError(
      "NO_WORKTREE",
      `Rove cannot tell which computer has the files of "${task.title}", so nothing was done`,
    )
  return { machine: link.machine, taskId: link.taskId }
}

export function linkedCheckouts(
  tasks: readonly SerializedTask[],
  remoteTasks: readonly SerializedTask[],
): SerializedTask[] {
  const paths = new Set(tasks.flatMap((task) => (task.workspace?.machine ? [task.workspace.path] : [])))
  return remoteTasks.filter((task) => !task.sharesWorkspaceOf && paths.has(task.worktreePath))
}

const place = (machine: string | undefined, path: string | undefined) => JSON.stringify([machine, path])

export function withCodeThere(
  rows: readonly TaskRow[],
  tasks: readonly SerializedTask[],
  checkouts: readonly TaskRow[],
): TaskRow[] {
  if (checkouts.length === 0) return [...rows]
  const there = new Map(checkouts.map((row) => [place(row.machine?.id, row.workspace), row]))
  const links = new Map(tasks.flatMap((task) => (task.workspace?.machine ? [[task.id, task.workspace]] : [])))
  return rows.map((row) => {
    const link = links.get(row.id)
    const code = link && there.get(place(link.machine, link.path))
    if (!code) return row
    return {
      ...row,
      branch: code.branch,
      ownsBranch: code.ownsBranch === true && !code.machine?.stale,
      ...(code.baseRef ? { baseRef: code.baseRef } : {}),
      ...(code.changes ? { changes: code.changes } : {}),
      ...(code.pr ? { pr: code.pr, prChip: code.prChip, prChipStale: code.prChipStale } : {}),
    }
  })
}
