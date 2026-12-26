import { existsSync } from "node:fs"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { isDiskFull, userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { detectWorktreeOpener, openWorktree } from "@sma1lboy/rove-core/worktree/worktree-opener.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"

type OpenTaskWorktreeDeps = {
  taskPath?: string
  ensureWorktree: (id: string) => Promise<string>
  notifyError: (message: string) => void
  noEditorMessage: string
  openFailedMessage: (label: string) => string
}

export async function requestTaskWorktreeOpen(id: string, deps: OpenTaskWorktreeDeps): Promise<void> {
  let path = deps.taskPath
  if (!path || !existsSync(path)) {
    try {
      path = await deps.ensureWorktree(id)
    } catch (error) {
      deps.notifyError(
        isDiskFull(error)
          ? t("tasks.toast.noDiskSpace")
          : t("tasks.toast.worktreeErrorGeneric", { message: userFacingErrorMessage(error) }),
      )
      return
    }
  }
  if (!path || !existsSync(path)) return

  const opener = detectWorktreeOpener()
  if (!opener) {
    deps.notifyError(deps.noEditorMessage)
    return
  }
  if (!openWorktree(path, opener)) {
    deps.notifyError(deps.openFailedMessage(opener.label))
  }
}

export function openTaskWorktreeFor(
  id: string,
  opts: {
    tasks: readonly Task[]
    ensureWorktree: (id: string) => Promise<string>
    notifyError: (message: string) => void
  },
): void {
  const task = opts.tasks.find((row) => row.id === id)
  if (runsBot(task?.connector)) return
  if (task?.origin && task.origin.machineId !== "local") {
    opts.notifyError(t("tasks.machine.onlyThere", { host: task.origin.hostLabel }))
    return
  }
  void requestTaskWorktreeOpen(id, {
    taskPath: task?.worktreePath,
    ensureWorktree: opts.ensureWorktree,
    notifyError: opts.notifyError,
    noEditorMessage: t("tasks.toast.noEditor"),
    openFailedMessage: (label) => t("tasks.toast.openWorktreeFailed", { label }),
  })
}
