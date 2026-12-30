import { type RelaunchProcess, relaunchSelf } from "@sma1lboy/rove-api/cli/self-relaunch.ts"
import type { ReadableState } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { CURRENT_VERSION, isNewerSemver } from "@sma1lboy/rove-core/version.ts"
import { flushClientLog, logClient } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { coreToFollow, followedBy } from "@sma1lboy/rove-daemon/client/follow.ts"
import { holdsStdin, stdinLeaseEnv } from "./stdin-lease.ts"

const LOOK_MS = 5_000
const HANDS_OFF_MS = 10_000
const HANDS_ON = /^(?:term\.(?:input|paste)|voice\.(?:stream|send|transcribe)|tab\.send|attachment\.)/

let handsOnAt = 0
let running = 0

export async function whileInUse<T>(op: string, run: () => Promise<T>): Promise<T> {
  if (!HANDS_ON.test(op)) return run()
  running++
  try {
    return await run()
  } finally {
    running--
    handsOnAt = Date.now()
  }
}

export const inUse = (now = Date.now()): boolean => running > 0 || now - handsOnAt < HANDS_OFF_MS

const ONE_SHOT = new Set(["--rotate-token", "--rotate-relay"])

export const bridgeArgs = (argv: readonly string[] = process.argv): string[] => argv.filter((arg) => !ONE_SHOT.has(arg))

let giveUpPorts = (): void => {}

export function beforeRelaunch(release: () => void): void {
  giveUpPorts = release
}

export async function relaunchBridge(next: {
  readonly proc: RelaunchProcess
  readonly env: NodeJS.ProcessEnv
}): Promise<void> {
  if (process.platform !== "win32") {
    await relaunchSelf({ renderer: null, proc: next.proc, env: { ...next.env, ...stdinLeaseEnv() } })
    return
  }
  giveUpPorts()
  await relaunchSelf({ renderer: null, ...next, ...(holdsStdin() ? { stdin: "ignore" } : {}) })
}

export function followDaemon(
  version: ReadableState<string | null>,
  busy: () => boolean,
  deps = { toFollow: coreToFollow, inUse: () => inUse(), relaunch: relaunchBridge, lookMs: LOOK_MS },
): void {
  let watching = false
  const look = async (): Promise<void> => {
    const core = await deps.toFollow().catch(() => null)
    if (!core) {
      watching = false
      return
    }
    if (deps.inUse() || busy()) {
      setTimeout(() => void look(), deps.lookMs).unref()
      return
    }
    logClient("follow", `moving to Rove ${core.version}, which the daemon runs on`)
    await flushClientLog()
    await deps.relaunch(followedBy(core, bridgeArgs().slice(2)))
  }
  const check = (): void => {
    const now = version.get()
    if (watching || !now || !isNewerSemver(now, CURRENT_VERSION)) return
    watching = true
    void look()
  }
  version.subscribe(check)
  check()
}
