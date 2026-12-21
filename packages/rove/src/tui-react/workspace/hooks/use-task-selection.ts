import { errorMessage, isDiskFull, userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { TASK_DELETING_CODE, TaskDeletingError } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"

export function activationErrorMessage(
  error: unknown,
  translate: (key: string, vars?: Record<string, string>) => string,
): string {
  const message = errorMessage(error)
  if (message.includes(TASK_DELETING_CODE)) return translate("tasks.toast.worktreeErrorDeleting")
  if (/not a git repository|does not appear to be a git repo/i.test(message))
    return translate("tasks.toast.worktreeErrorNotGit")
  if (isDiskFull(error)) return translate("tasks.toast.noDiskSpace")
  return translate("tasks.toast.worktreeErrorGeneric", { message: userFacingErrorMessage(error) })
}

type ActivateWorkspaceTaskOptions = {
  getTask: (id: string) => Task | undefined
  ensureWorktree: (id: string) => Promise<string>
  selectTask: (id: string) => void
  focusWorkspace: () => void
  reportError: (error: unknown) => void
  isCurrent?: () => boolean
}

export async function activateWorkspaceTask(opts: ActivateWorkspaceTaskOptions, id: string): Promise<boolean> {
  const task = opts.getTask(id)
  if (task?.deletion) {
    opts.reportError(new TaskDeletingError(id))
    return false
  }
  if (task?.origin && task.origin.machineId !== "local") {
    opts.selectTask(id)
    opts.focusWorkspace()
    return true
  }
  if (!task?.worktreePath) {
    try {
      await opts.ensureWorktree(id)
    } catch (error) {
      opts.reportError(error)
      return false
    }
  }
  if (opts.isCurrent?.() === false) return false
  opts.selectTask(id)
  opts.focusWorkspace()
  return true
}

export function firstSelectableTask(
  tasks: readonly Task[],
  activeId: string | null,
  lastActiveId?: string | null,
): Task | undefined {
  const alive = (id: string | null | undefined): Task | undefined =>
    id ? tasks.find((task) => task.id === id && !task.deletion) : undefined
  const active = alive(activeId) ?? alive(lastActiveId)
  if (active) return active
  const live = tasks.filter((task) => !task.deletion)
  const newest = (pool: readonly Task[]): Task | undefined =>
    pool.length > 0 ? pool.reduce((best, task) => (task.updatedAt > best.updatedAt ? task : best)) : undefined
  return (
    newest(live.filter((task) => task.routine === undefined)) ?? newest(live) ?? tasks.find((task) => !task.deletion)
  )
}

export function previousTaskTarget(
  tasks: readonly Task[],
  previousId: string | null,
  selectedId: string | null,
): string | null {
  if (!previousId || previousId === selectedId) return null
  const task = tasks.find((candidate) => candidate.id === previousId)
  return task && task.archived !== true && !task.deletion ? previousId : null
}
