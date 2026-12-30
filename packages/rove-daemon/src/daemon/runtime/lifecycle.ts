import { RoveDaemonClient } from "../../client/index.ts"
import type { DaemonStopReason } from "../activity/stop-reason.ts"
import { isForeignDaemonHome } from "../contracts/protocol-compat.ts"
import { FOREIGN_HOME_STOP_REFUSED, PTY_STOP_REFUSED } from "../contracts/protocol.ts"
import { heldHomeOwnerPid } from "../infra/home-lease.ts"
import { resolveDaemonHomeDir } from "../infra/paths.ts"
import { isProcessAlive } from "../infra/process-alive.ts"
import { processOfRecord, runsSomethingElse } from "../infra/process-record.ts"
import { cleanupStaleSocket, readPidFile } from "./socket-guard.ts"

export type DaemonStopMethod = "absent" | "graceful" | "sigterm" | "sigkill" | "refused" | "survived"

export interface StopDaemonResult {
  pid: number | null
  method: DaemonStopMethod
}

export { isProcessAlive }

const SIGTERM_AFTER_MS = 6_000
const SIGKILL_AFTER_MS = 8_000
const SIGKILL_WAIT_MS = 2_000

export async function runningDaemonPid(
  socketPath: string,
  pidPath: string,
  homeDir = resolveDaemonHomeDir(),
): Promise<number | null> {
  const owner = await heldHomeOwnerPid(homeDir, socketPath)
  if (owner !== null && isProcessAlive(owner) && !runsSomethingElse(owner)) return owner
  const filed = await readPidFile(pidPath)
  return filed !== null && isProcessAlive(filed) && processOfRecord(filed, pidPath) === "ours" ? filed : null
}

async function exitsWithin(pid: number, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms
  while (isProcessAlive(pid)) {
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return true
}

function signal(pid: number, name: NodeJS.Signals): void {
  try {
    process.kill(pid, name)
  } catch {}
}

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
  opts: {
    readonly reason?: DaemonStopReason
    readonly force?: boolean
    readonly homeDir?: string
    readonly roveVersion?: string
  } = {},
): Promise<StopDaemonResult> {
  const homeDir = opts.homeDir ?? resolveDaemonHomeDir()
  const filed = await readPidFile(pidPath)
  const running = await runningDaemonPid(socketPath, pidPath, homeDir)
  const oldPid = running ?? filed
  const targetPid = running !== process.pid ? running : null
  let method: DaemonStopMethod = targetPid !== null ? "graceful" : "absent"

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
      ...(opts.roveVersion ? { roveVersion: opts.roveVersion } : {}),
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

  if (targetPid !== null && !(await exitsWithin(targetPid, SIGTERM_AFTER_MS))) {
    method = "sigterm"
    signal(targetPid, "SIGTERM")
    if (!(await exitsWithin(targetPid, SIGKILL_AFTER_MS - SIGTERM_AFTER_MS))) {
      method = "sigkill"
      signal(targetPid, "SIGKILL")
      if (!(await exitsWithin(targetPid, SIGKILL_WAIT_MS))) method = "survived"
    }
  }

  await cleanupStaleSocket(socketPath, pidPath, running === null ? filed : null)
  return { pid: oldPid, method }
}
