import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { errorWithHint, failedText } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { firstLine } from "../../../tui/lib/first-line"

export interface RerunChecksDeps {
  readonly orchestrator: Pick<RemoteOrchestrator, "rerunFailedChecks">
  readonly notifyInfo: (message: string) => void
  readonly notifyNeedsInput: (message: string) => void
  readonly notifyError: (message: string) => void
  readonly t: (key: string, params?: Record<string, string | number>) => string
}

export async function rerunChecksAction(deps: RerunChecksDeps, taskId: string): Promise<void> {
  const { t } = deps
  try {
    const res = await deps.orchestrator.rerunFailedChecks(taskId)
    if (res.unavailable) {
      deps.notifyError(t("files.toast.ciChecksUnavailable", { detail: firstLine(res.unavailable.detail) }))
      return
    }
    if (res.rerunRuns > 0) {
      deps.notifyInfo(t("tasks.rerun.started"))
    }
    if (res.refused) {
      deps.notifyError(t("tasks.rerun.refused", { detail: firstLine(res.refused) }))
    }
    if (res.external > 0) {
      deps.notifyNeedsInput(t("tasks.rerun.external"))
    }
    if (res.rerunRuns === 0 && !res.refused && res.external === 0) {
      deps.notifyInfo(t("tasks.rerun.none"))
    }
  } catch (err) {
    deps.notifyError(failedText(err, errorWithHint(err), (detail) => t("tasks.rerun.refused", { detail })))
  }
}
