import { unlink } from "node:fs/promises"
import { RoveDaemonClient } from "../client/index.ts"
import { PTY_STOP_REFUSED } from "./protocol.ts"
import { isProcessAlive, readPidFile } from "./socket-guard.ts"
import type { DaemonStopReason } from "./stop-reason.ts"

export type DaemonStopMethod = "absent" | "graceful" | "sigterm" | "sigkill" | "refused"

export interface StopDaemonResult {
  pid: number | null
  method: DaemonStopMethod
}

export { isProcessAlive }

export async function stopDaemonProcess(
  socketPath: string,
  pidPath: string,
  opts: { readonly reason?: DaemonStopReason; readonly force?: boolean } = {},
): Promise<StopDaemonResult> {
  const oldPid = await readPidFile(pidPath)
  const targetPid = oldPid !== null && oldPid !== process.pid ? oldPid : null
  const wasAlive = targetPid !== null && isProcessAlive(targetPid)
  let method: DaemonStopMethod = wasAlive ? "graceful" : "absent"

  const client = new RoveDaemonClient(socketPath)
  const refusal = client
    .request("daemon.stop", { reason: opts.reason ?? "stop", ...(opts.force ? { force: true } : {}) })
    .then(
      () => false,
      (err: unknown) => err instanceof Error && err.name === PTY_STOP_REFUSED,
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

  const survivor = await readPidFile(pidPath)
  if (survivor !== null && survivor !== process.pid && isProcessAlive(survivor)) {
    return { pid: oldPid, method }
  }
  await unlink(socketPath).catch(() => {})
  await unlink(pidPath).catch(() => {})
  return { pid: oldPid, method }
}
