import type { ArchiveResult } from "@sma1lboy/rove-client/client/remote-orchestrator-writes.ts"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { errorWithHint, failedText } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { ToastOptions } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { ArchivePreflightRow } from "@sma1lboy/rove-daemon/daemon/contracts/archive-contracts.ts"
import { BOT_CHAT_CONNECTOR } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"

const BUSY_RE = /\bTASK_BUSY: /
const REFUSAL_RE = /\bTASK_BUSY: ([\s\S]*)$/

export interface ArchiveTaskDeps {
  readonly orchestrator: Pick<RemoteOrchestrator, "archiveTask">
  readonly confirmBusy: (title: string, lost: readonly string[]) => Promise<boolean>
  readonly preflight?: (taskId: string) => Promise<readonly ArchivePreflightRow[]>
  readonly confirmLost?: (title: string, lost: readonly string[]) => Promise<boolean>
  readonly ownedSandbox?: (taskId: string) => string | undefined
  readonly confirmSandbox?: (title: string, machine: string) => Promise<boolean>
  readonly pickChildren?: (title: string, count: number) => Promise<"promote" | "cascade" | undefined>
  readonly tasks?: () => readonly (Pick<Task, "parentTaskId" | "archived" | "worktreeOnly"> &
    Partial<Pick<Task, "id" | "title" | "connector">>)[]
  readonly notifyInfo: (message: string, opts?: ToastOptions) => void
  readonly notifyError: (message: string) => void
  readonly onUnarchived?: (taskId: string) => void
  readonly t: (key: string, params?: Record<string, string | number>) => string
}

async function preflight(deps: ArchiveTaskDeps, taskId: string): Promise<readonly ArchivePreflightRow[]> {
  try {
    return (await deps.preflight?.(taskId)) ?? []
  } catch (err) {
    console.error("[rove archive] preflight failed:", err)
    return []
  }
}

export async function archiveTaskAction(
  deps: ArchiveTaskDeps,
  task: Pick<Task, "id" | "title" | "archived">,
): Promise<boolean> {
  const { t } = deps
  const archive = task.archived !== true
  const title = task.title
  const under = archive ? (deps.tasks?.() ?? []).filter((row) => row.parentTaskId === task.id) : []
  const isChat = (row: (typeof under)[number]) => row.connector === BOT_CHAT_CONNECTOR
  const children = under.filter((row) => row.archived !== true && row.worktreeOnly !== true && !isChat(row))
  const staying = new Set([String(task.id), ...under.filter(isChat).map((row) => String(row.id))])
  const box = archive ? deps.ownedSandbox?.(String(task.id)) : undefined
  if (box !== undefined && deps.confirmSandbox && !(await deps.confirmSandbox(title, box))) return false
  let promote = false
  if (children.length > 0 && deps.pickChildren) {
    const choice = await deps.pickChildren(title, children.length)
    if (choice === undefined) return false
    promote = choice === "promote"
  }
  const checked = (archive ? await preflight(deps, String(task.id)) : []).filter(
    (row) => !promote || staying.has(row.taskId),
  )
  const nameOf = (id: string) => deps.tasks?.().find((row) => String(row.id) === id)?.title ?? title
  const lost = checked.filter((row) => row.lost).map((row) => nameOf(row.taskId))
  const blocked = checked.some((row) => row.blocked)
  if (lost.length > 0 && !blocked && deps.confirmLost && !(await deps.confirmLost(title, lost))) return false
  const fail = (err: unknown, archiving: boolean): false => {
    const msg = errorWithHint(err)
    const key = archiving ? "tasks.archive.failed" : "tasks.archive.restoreFailed"
    deps.notifyError(failedText(err, REFUSAL_RE.exec(msg)?.[1] ?? msg, (error) => t(key, { error })))
    return false
  }
  const restore = async (back: ArchiveResult): Promise<void> => {
    try {
      await deps.orchestrator.archiveTask(task.id, false, false, false, back)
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
        ...(promote && !res?.promoted
          ? {}
          : { action: { label: t("tasks.archive.undo"), onPress: () => void restore(res) } }),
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
    if (!(await deps.confirmBusy(title, lost))) return false
    try {
      return await run(true)
    } catch (retryErr) {
      return fail(retryErr, archive)
    }
  }
}
