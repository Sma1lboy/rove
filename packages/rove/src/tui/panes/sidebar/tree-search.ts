import { repoBasename } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { isNamedDir, worktreeRowLabel } from "@sma1lboy/rove-client/sidebar/tree-labels.ts"
import { fuzzyMatch } from "@sma1lboy/rove-core/lib/pure/display/fuzzy.ts"
import { prMatches } from "@sma1lboy/rove-core/lib/pure/pr/pr-query.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { TreeRow } from "./tree-core"

function rowHaystacks(row: TreeRow, liveBranch?: (task: Task) => string): readonly string[] {
  if (row.kind === "project") return [row.label]
  const task = row.task
  const title = task.kind !== "dir" || isNamedDir(task) ? task.title : ""
  const liveBranchName = liveBranch?.(task)
  return [
    worktreeRowLabel(task, { liveBranch: liveBranchName }),
    liveBranchName || task.branch,
    title,
    repoBasename(task.repo),
  ]
}

function matchesRow(query: string, row: TreeRow, liveBranch?: (task: Task) => string): boolean {
  if (row.kind !== "project" && prMatches(query, [row.task.prStatus, ...(row.task.sessionPrs ?? [])])) return true
  return rowHaystacks(row, liveBranch).some((field) => field !== "" && fuzzyMatch(query, field))
}

export function filterTreeRows(
  rows: readonly TreeRow[],
  query: string,
  liveBranch?: (task: Task) => string,
): TreeRow[] {
  const q = query.trim()
  if (q === "") return [...rows]

  const projectOf = new Map<string, string>()
  const taskRows = new Map<string, TreeRow>()
  let header: string | null = null
  for (const row of rows) {
    if (row.kind === "project") header = row.id
    else if (header !== null) projectOf.set(row.id, header)
    if (row.kind === "worktree") taskRows.set(row.id, row)
  }
  const parentRowId = (row: TreeRow): string | undefined => {
    const parent = row.kind === "worktree" ? row.task.parentTaskId : undefined
    return parent !== undefined && taskRows.has(parent) ? parent : undefined
  }

  const selfMatch = new Set<string>()
  const keep = new Set<string>()
  for (const row of rows) {
    if (!matchesRow(q, row, liveBranch)) continue
    selfMatch.add(row.id)
    keep.add(row.id)
    if (row.kind === "project") continue
    const project = projectOf.get(row.id)
    if (project !== undefined) keep.add(project)
    for (let up = parentRowId(row); up !== undefined && !keep.has(up); ) {
      keep.add(up)
      const parentRow = taskRows.get(up)
      up = parentRow ? parentRowId(parentRow) : undefined
    }
  }

  const underMatchedParent = (row: TreeRow): boolean => {
    const seen = new Set<string>()
    for (let up = parentRowId(row); up !== undefined && !seen.has(up); ) {
      if (selfMatch.has(up)) return true
      seen.add(up)
      const parentRow = taskRows.get(up)
      up = parentRow ? parentRowId(parentRow) : undefined
    }
    return false
  }

  const out: TreeRow[] = []
  for (const row of rows) {
    if (row.kind === "project") {
      if (keep.has(row.id)) out.push(row)
      continue
    }
    const project = projectOf.get(row.id)
    const underMatchedProject = project !== undefined && selfMatch.has(project)
    if (underMatchedProject || keep.has(row.id) || underMatchedParent(row)) out.push(row)
  }
  return out
}
