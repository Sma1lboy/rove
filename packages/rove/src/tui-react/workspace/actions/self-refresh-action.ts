import { type SelfRefreshInputs, planSelfRefresh, relaunchSelf } from "@sma1lboy/rove-api/cli/self-relaunch.ts"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { RestorableRenderer } from "@sma1lboy/rove-core/lib/pure/display/restore-terminal.ts"

export type { SelfRefreshInputs } from "@sma1lboy/rove-api/cli/self-relaunch.ts"

export interface SelfRefreshDeps {
  readonly orchestrator: Pick<RemoteOrchestrator, "restartDaemon">
  readonly renderer: RestorableRenderer | null | undefined
  readonly confirm: () => Promise<boolean>
  readonly notifyError: (message: string) => void
  readonly t: (key: string, params?: Record<string, string | number>) => string
  readonly relaunch?: typeof relaunchSelf
}

export async function selfRefreshAction(deps: SelfRefreshDeps, inputs: SelfRefreshInputs): Promise<boolean> {
  const plan = planSelfRefresh(inputs)
  if (plan.kind === "unavailable") {
    deps.notifyError(deps.t("update.refresh.installGone"))
    return false
  }
  if (plan.kind === "current") {
    deps.notifyError(deps.t("update.refresh.alreadyCurrent"))
    return false
  }
  if (!(await deps.confirm())) return false
  if (plan.restartDaemon) await deps.orchestrator.restartDaemon()
  return (deps.relaunch ?? relaunchSelf)({ renderer: deps.renderer, notice: deps.t("update.refresh.relaunching") })
}
