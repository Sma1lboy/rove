import { setUpAgentsAtLaunch } from "@sma1lboy/rove-api/cli/hook-cmd.ts"
import { keepAgentsSetUp } from "@sma1lboy/rove-core/engine/routing/agent-setup.ts"
import { logDaemonError } from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"

const LOOK_MS = 30_000

export async function watchAgentSetUp(): Promise<() => void> {
  const logged = (err: unknown) => logDaemonError("agent-setup", err)
  await setUpAgentsAtLaunch().catch(logged)
  const timer = setInterval(() => void keepAgentsSetUp({ refresh: false }).catch(logged), LOOK_MS)
  timer.unref()
  return () => clearInterval(timer)
}
