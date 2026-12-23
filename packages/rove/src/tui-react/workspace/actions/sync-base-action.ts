import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { errorWithHint, failedText } from "@sma1lboy/rove-core/lib/pure/error-message.ts"

const CONFLICT_RE = /SYNC_CONFLICT(?:: )?(.*)/
const DIRTY_RE = /SYNC_WORKTREE_DIRTY(?:: )?(.*)/

export interface SyncBaseDeps {
  readonly orchestrator: Pick<RemoteOrchestrator, "syncBase">
  readonly notifyInfo: (message: string) => void
  readonly notifyNeedsInput: (message: string) => void
  readonly notifyError: (message: string) => void
  readonly t: (key: string, params?: Record<string, string | number>) => string
}

export async function syncBaseAction(deps: SyncBaseDeps, taskId: string): Promise<boolean> {
  const { t } = deps
  try {
    const res = await deps.orchestrator.syncBase(taskId)
    deps.notifyInfo(
      res.alreadyCurrent
        ? t("tasks.sync.alreadyCurrent", { base: res.baseRef })
        : t("tasks.sync.done", { base: res.baseRef }),
    )
    return true
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const coded = err instanceof ApiError ? `${err.code}: ${msg}` : msg
    const conflict = CONFLICT_RE.exec(coded)
    const dirty = DIRTY_RE.exec(coded)
    if (conflict) deps.notifyNeedsInput(t("tasks.sync.conflict", { files: conflict[1]?.trim() || "?" }))
    else if (dirty) deps.notifyNeedsInput(t("tasks.sync.dirty", { files: dirty[1]?.trim() || "?" }))
    else deps.notifyError(failedText(err, errorWithHint(err), (error) => t("tasks.sync.failed", { error })))
    return false
  }
}
