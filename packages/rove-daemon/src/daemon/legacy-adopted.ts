export interface LegacyAdoptCandidate {
  readonly id: string
  readonly title: string
  readonly worktreePath: string
  readonly kind?: string
  readonly status?: string
  readonly archived?: boolean
  readonly worktreeOnly?: boolean
  readonly routine?: unknown
  readonly parentTaskId?: string | null
  readonly sharesWorkspaceOf?: string
}

function dirName(p: string): string {
  return (
    p
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .at(-1) ?? ""
  )
}

export function legacyAdoptedTasks<T extends LegacyAdoptCandidate>(tasks: readonly T[]): T[] {
  return tasks.filter(
    (t) =>
      (t.kind ?? "task") === "task" &&
      t.status === "backlog" &&
      !t.archived &&
      !t.worktreeOnly &&
      !t.routine &&
      !t.parentTaskId &&
      !t.sharesWorkspaceOf &&
      t.worktreePath !== "" &&
      t.title === dirName(t.worktreePath),
  )
}
