import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { landRefusalText } from "@sma1lboy/rove-core/lib/pure/land-refusal.ts"

const LAND_CONFLICT_RE = /LAND_CONFLICT/
const MAIN_DIRTY_RE = /MAIN_CHECKOUT_DIRTY/

export interface LandTaskDeps {
  readonly orchestrator: Pick<RemoteOrchestrator, "landTask" | "landPreflight">
  readonly confirm: (body: string) => Promise<boolean>
  readonly notifyInfo: (message: string) => void
  readonly notifyNeedsInput: (message: string) => void
  readonly notifyError: (message: string) => void
  readonly t: (key: string, params?: Record<string, string | number>) => string
  readonly callerCwd: string
}

export async function landTaskAction(deps: LandTaskDeps, taskId: string, branchLabel: string): Promise<boolean> {
  const { t } = deps
  let preflight: Awaited<ReturnType<RemoteOrchestrator["landPreflight"]>>
  try {
    preflight = await deps.orchestrator.landPreflight(taskId)
  } catch (err) {
    deps.notifyError(t("worktrees.land.failed", { error: err instanceof Error ? err.message : String(err) }))
    console.error("[rove land] preflight failed:", err)
    return false
  }
  if (preflight.refusal) {
    if (preflight.refusal === "MAIN_CHECKOUT_DIRTY") deps.notifyNeedsInput(t("worktrees.land.dirtyBase"))
    else deps.notifyError(landRefusalText(t, { ...preflight, refusal: preflight.refusal }, branchLabel))
    return false
  }
  const body = t(preflight.ahead === 1 ? "worktrees.land.confirmBodyOne" : "worktrees.land.confirmBody", {
    branch: branchLabel,
    landedOn: preflight.landedOn,
    commits: preflight.ahead ?? "?",
  })
  if (!(await deps.confirm(body))) return false
  try {
    const res = await deps.orchestrator.landTask(taskId, { callerCwd: deps.callerCwd })
    deps.notifyInfo(t("worktrees.land.done", { branch: res.branch, landedOn: res.landedOn, commit: res.commit }))
    const cleanup = res.worktree
    if (cleanup && !cleanup.removed) {
      deps.notifyNeedsInput(t("worktrees.land.worktreeKept", { reason: cleanup.reason ?? "refused" }))
    } else if (cleanup?.reason) {
      deps.notifyNeedsInput(t("worktrees.land.worktreePathStale", { reason: cleanup.reason }))
    }
    if (cleanup?.residue) {
      deps.notifyNeedsInput(
        t("worktrees.land.worktreeResidue", { path: cleanup.residue.path, reason: cleanup.residue.reason }),
      )
    }
    return true
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (LAND_CONFLICT_RE.test(msg)) deps.notifyNeedsInput(t("worktrees.land.conflict", { files: msg }))
    else if (MAIN_DIRTY_RE.test(msg)) deps.notifyNeedsInput(t("worktrees.land.dirtyBase"))
    else deps.notifyError(t("worktrees.land.failed", { error: msg }))
    console.error("[rove land] failed:", err)
    return false
  }
}
