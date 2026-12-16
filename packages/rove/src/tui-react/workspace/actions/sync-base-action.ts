import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"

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
    const conflict = CONFLICT_RE.exec(msg)
    const dirty = DIRTY_RE.exec(msg)
    if (conflict) deps.notifyNeedsInput(t("tasks.sync.conflict", { files: conflict[1]?.trim() || "?" }))
    else if (dirty) deps.notifyNeedsInput(t("tasks.sync.dirty", { files: dirty[1]?.trim() || "?" }))
    else deps.notifyError(t("tasks.sync.failed", { error: msg }))
    return false
  }
}
