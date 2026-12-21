import { RoveDaemonClient } from "../../client/index.ts"
import type { DaemonStopReason } from "../activity/stop-reason.ts"
import { isForeignDaemonHome } from "../contracts/protocol-compat.ts"
import { FOREIGN_HOME_STOP_REFUSED, PTY_STOP_REFUSED } from "../contracts/protocol.ts"
import { resolveDaemonHomeDir } from "../infra/paths.ts"
import { cleanupStaleSocket, isProcessAlive, readPidFile } from "./socket-guard.ts"

export type DaemonStopMethod = "absent" | "graceful" | "sigterm" | "sigkill" | "refused"

export interface StopDaemonResult {
  pid: number | null
  method: DaemonStopMethod
}

export { isProcessAlive }

export async function foreignHomeOf(
  client: RoveDaemonClient,
  ownHome = resolveDaemonHomeDir(),
): Promise<string | null> {
  const { promise: timeout, resolve } = Promise.withResolvers<null>()
  const timer = setTimeout(() => resolve(null), 2000)
  const hello = await Promise.race([
    client.request<{ homeDir?: string }>("hello", { tasks: false }).catch(() => null),
    timeout,
  ])
  clearTimeout(timer)
  const daemonHome = typeof hello?.homeDir === "string" ? hello.homeDir : undefined
  return daemonHome && isForeignDaemonHome(daemonHome, ownHome) ? daemonHome : null
}

export function foreignHomeMessage(daemonHome: string, socketPath: string): string {
  return `the daemon at ${socketPath} serves ${daemonHome}, not ${resolveDaemonHomeDir()}; refusing to stop it. ROVE_DAEMON_SOCKET_PATH points outside ROVE_HOME_DIR — unset it`
}

export async function stopDaemonProcess(
  socketPath: string,
  pidPath: string,
  opts: { readonly reason?: DaemonStopReason; readonly force?: boolean; readonly homeDir?: string } = {},
): Promise<StopDaemonResult> {
  const homeDir = opts.homeDir ?? resolveDaemonHomeDir()
  const oldPid = await readPidFile(pidPath)
  const targetPid = oldPid !== null && oldPid !== process.pid ? oldPid : null
  const wasAlive = targetPid !== null && isProcessAlive(targetPid)
  let method: DaemonStopMethod = wasAlive ? "graceful" : "absent"

  const client = new RoveDaemonClient(socketPath)
  if ((await foreignHomeOf(client, homeDir)) !== null) {
    client.close()
    return { pid: oldPid, method: "refused" }
  }
  const refusal = client
    .request("daemon.stop", {
      reason: opts.reason ?? "stop",
      homeDir,
      ...(opts.force ? { force: true } : {}),
    })
    .then(
      () => false,
      (err: unknown) =>
        err instanceof Error && (err.name === PTY_STOP_REFUSED || err.name === FOREIGN_HOME_STOP_REFUSED),
    )
  const { promise: stopTimeout, resolve: timedOut } = Promise.withResolvers<boolean>()
  setTimeout(() => timedOut(false), 2000)
  const refused = await Promise.race([refusal, stopTimeout])
  client.close()
  if (refused) return { pid: oldPid, method: "refused" }

  if (wasAlive && targetPid !== null) {
    const deadline = Date.now() + 5000
    let escalated = false
    while (Date.now() < deadline) {
      if (!isProcessAlive(targetPid)) break
      if (!escalated && Date.now() - (deadline - 5000) > 2000) {
        try {
          process.kill(targetPid, "SIGTERM")
        } catch {}
        method = "sigterm"
        escalated = true
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    if (isProcessAlive(targetPid)) {
      try {
        process.kill(targetPid, "SIGKILL")
        method = "sigkill"
        await new Promise((resolve) => setTimeout(resolve, 100))
      } catch {}
    }
  }

  await cleanupStaleSocket(socketPath, pidPath)
  return { pid: oldPid, method }
}
