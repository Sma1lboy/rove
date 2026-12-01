import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"

export interface RerunChecksDeps {
  readonly orchestrator: Pick<RemoteOrchestrator, "rerunFailedChecks">
  readonly notifyInfo: (message: string) => void
  readonly notifyNeedsInput: (message: string) => void
  readonly notifyError: (message: string) => void
  readonly t: (key: string, params?: Record<string, string | number>) => string
}

function firstLine(detail: string): string {
  return (
    detail
      .split("\n")
      .find((line) => line.trim().length > 0)
      ?.trim() ?? detail.trim()
  )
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
    deps.notifyError(t("tasks.rerun.refused", { detail: err instanceof Error ? err.message : String(err) }))
  }
}
