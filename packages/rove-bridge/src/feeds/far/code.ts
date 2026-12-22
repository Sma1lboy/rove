import { readRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { CodeHome } from "../../ops/types.ts"
import type { TaskRow } from "../../transport/protocol.ts"

export function codeHome(task: SerializedTask | undefined): CodeHome | undefined {
  if (task?.workspace?.backend !== "remote" || !task.worktreePath) return undefined
  const link = readRemoteWorkspace(task.worktreePath)
  return link ? { machine: link.machine, taskId: link.taskId } : undefined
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
      ownsBranch: !code.machine?.stale,
      ...(code.baseRef ? { baseRef: code.baseRef } : {}),
      ...(code.changes ? { changes: code.changes } : {}),
      ...(code.pr ? { pr: code.pr, prChip: code.prChip, prChipStale: code.prChipStale } : {}),
    }
  })
}
