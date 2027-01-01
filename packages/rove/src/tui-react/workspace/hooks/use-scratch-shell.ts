import { homedir } from "node:os"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { getGlobalDefaultVendor } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { defaultDaemonLogPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { shellScratchTasks } from "../tabs/terminal-tabs-shared"

export type ScratchModelPick = {
  readonly model?: string
  readonly modelEffort?: string
  readonly dir?: string
  readonly sent?: () => void
}

export function useScratchShell(deps: {
  readonly orchestrator: RemoteOrchestrator
  readonly enterTask: (taskId: string) => void
  readonly notifyError: (message: string) => void
  readonly seedPrompt: (taskId: string, prompt: string) => void
}): {
  openScratchShell: (vendor: VendorId | undefined, prompt?: string, pick?: ScratchModelPick) => void
  reportProblem: () => void
} {
  const { orchestrator, enterTask, notifyError } = deps

  const openScratchShell = (vendor: VendorId | undefined, prompt?: string, pick?: ScratchModelPick): void => {
    const { dir, sent, ...modelPick } = pick ?? {}
    void orchestrator
      .openDirectoryTask({
        ...(dir ? { dir } : { dir: homedir(), noProject: true }),
        ...(vendor ? { vendor, ...modelPick } : { shell: true }),
        ...(prompt?.trim() ? { title: deriveTitleFromPrompt(prompt) } : {}),
      })
      .then((task) => {
        if (!vendor) shellScratchTasks.add(task.id)
        if (vendor && prompt) deps.seedPrompt(task.id, prompt)
        enterTask(task.id)
        sent?.()
      })
      .catch((err) => notifyError(t("tasks.toast.scratchOpenFailed", { message: userFacingErrorMessage(err) })))
  }

  const reportProblem = (): void =>
    openScratchShell(
      getGlobalDefaultVendor() ?? DEFAULT_TASK_VENDOR,
      t("help.reportPrompt", { logPath: defaultDaemonLogPath() }),
    )

  return { openScratchShell, reportProblem }
}
