import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { ToastOptions } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"

const BUSY_RE = /\bTASK_BUSY: /
const REFUSAL_RE = /\bTASK_BUSY: ([\s\S]*)$/

export interface ArchiveTaskDeps {
  readonly orchestrator: Pick<RemoteOrchestrator, "archiveTask">
  readonly confirmBusy: (title: string) => Promise<boolean>
  readonly ownedSandbox?: (taskId: string) => string | undefined
  readonly confirmSandbox?: (title: string, machine: string) => Promise<boolean>
  readonly pickChildren?: (title: string, count: number) => Promise<"promote" | "cascade" | undefined>
  readonly tasks?: () => readonly Pick<Task, "parentTaskId" | "archived" | "worktreeOnly">[]
  readonly notifyInfo: (message: string, opts?: ToastOptions) => void
  readonly notifyError: (message: string) => void
  readonly onUnarchived?: (taskId: string) => void
  readonly t: (key: string, params?: Record<string, string | number>) => string
}

export async function archiveTaskAction(
  deps: ArchiveTaskDeps,
  task: Pick<Task, "id" | "title" | "archived">,
): Promise<boolean> {
  const { t } = deps
  const archive = task.archived !== true
  const title = task.title
  const children = archive
    ? (deps.tasks?.() ?? []).filter(
        (row) => row.parentTaskId === task.id && row.archived !== true && row.worktreeOnly !== true,
      )
    : []
  const box = archive ? deps.ownedSandbox?.(String(task.id)) : undefined
  if (box !== undefined && deps.confirmSandbox && !(await deps.confirmSandbox(title, box))) return false
  let promote = false
  if (children.length > 0 && deps.pickChildren) {
    const choice = await deps.pickChildren(title, children.length)
    if (choice === undefined) return false
    promote = choice === "promote"
  }
  const fail = (err: unknown, archiving: boolean): false => {
    const msg = err instanceof Error ? err.message : String(err)
    const error = REFUSAL_RE.exec(msg)?.[1] ?? msg
    deps.notifyError(archiving ? t("tasks.archive.failed", { error }) : t("tasks.archive.restoreFailed", { error }))
    return false
  }
  const restore = async (only?: readonly string[]): Promise<void> => {
    try {
      await deps.orchestrator.archiveTask(task.id, false, false, false, only)
      deps.onUnarchived?.(String(task.id))
      deps.notifyInfo(t("tasks.archive.restored", { title }))
    } catch (err) {
      fail(err, false)
    }
  }
  const run = async (force: boolean): Promise<boolean> => {
    const res = await deps.orchestrator.archiveTask(task.id, archive, force, promote)
    if (archive) {
      deps.notifyInfo(t("tasks.archive.done", { title }), {
        key: `archive:${task.id}`,
        action: {
          label: t("tasks.archive.undo"),
          onPress: () => void restore(res?.changed),
        },
      })
    } else {
      deps.onUnarchived?.(String(task.id))
      deps.notifyInfo(t("tasks.archive.restored", { title }))
    }
    return true
  }
  try {
    return await run(false)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (!archive || !BUSY_RE.test(msg)) return fail(err, archive)
    if (!(await deps.confirmBusy(title))) return false
    try {
      return await run(true)
    } catch (retryErr) {
      return fail(retryErr, archive)
    }
  }
}
