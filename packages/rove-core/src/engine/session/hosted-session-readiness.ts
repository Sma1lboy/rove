import type { EngineStartFailure } from "@sma1lboy/rove-core/types/start-failure.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type PtyPeekResult, engineGone } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import {
  engineExitCodeFromTail,
  plainTail,
  readPtyExitRecords,
  recordEngineExit,
} from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import type { FirstPrompt } from "./first-prompt.ts"
import type { PsSnapshot } from "./foreground.ts"
import {
  type HostedPromptDeliveryOpts,
  type PromptWriteOutcome,
  awaitPasteReady,
  writeHostedPromptIfLive,
} from "./hosted-prompt-delivery.ts"
import { awaitEngineInput } from "./hosted-screen-readiness.ts"
import type { HostedSessionRpc } from "./hosted-session-host.ts"
import { enginePresence } from "./session-engine-presence.ts"
import { REPO_INIT_TIMEOUT_SECONDS, initMarkerSaysFinished } from "./session-launch.ts"
import { engineExitFailure, engineStartFailure, startFailureText } from "./start-failure.ts"

const FIRST_MESSAGE_ENGINE_TIMEOUT_MS = 20_000
const FIRST_MESSAGE_POLL_INTERVAL_MS = 500
const FIRST_MESSAGE_SETTLE_MS = 1_500

export interface PasteFirstMessageOptions extends HostedPromptDeliveryOpts {
  readonly timeoutMs?: number
  readonly intervalMs?: number
  readonly settleMs?: number
  readonly menuTimeoutMs?: number
  readonly launchedAt?: number
  readonly snapshot?: PsSnapshot
  readonly sleep?: (ms: number) => Promise<void>
  readonly initMarkerPath?: string
  readonly initTimeoutMs?: number
  readonly whileLaunching?: boolean
}

export async function awaitEngineProcess(
  rpc: HostedSessionRpc,
  key: string,
  engineBin: string | undefined,
  opts: PasteFirstMessageOptions = {},
): Promise<{ readonly pid: number; readonly vendor: VendorId | null } | null> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const snapshot = opts.snapshot

  if (opts.initMarkerPath) {
    const initDeadline = Date.now() + (opts.initTimeoutMs ?? REPO_INIT_TIMEOUT_SECONDS * 1000)
    while (Date.now() < initDeadline) {
      const { sessions = [] } = await rpc.request<{ sessions?: PtySessionInfo[] }>("pty.list", {})
      const session = sessions.find((s) => s.key === key)
      if (!session?.alive) return null
      if (initMarkerSaysFinished(opts.initMarkerPath)) break
      await sleep(opts.intervalMs ?? FIRST_MESSAGE_POLL_INTERVAL_MS)
    }
  }

  const deadline = Date.now() + (opts.timeoutMs ?? FIRST_MESSAGE_ENGINE_TIMEOUT_MS)
  while (Date.now() < deadline) {
    const { sessions = [] } = await rpc.request<{ sessions?: PtySessionInfo[] }>("pty.list", {})
    const session = sessions.find((s) => s.key === key)
    if (!session?.alive) return null
    if (session.pid) {
      const presence = await enginePresence(session.pid, engineBin, snapshot)
      if (presence.kind === "engine") return { pid: session.pid, vendor: presence.vendor }
    }
    if (opts.whileLaunching && !session.launchRunning) return null
    await sleep(opts.intervalMs ?? FIRST_MESSAGE_POLL_INTERVAL_MS)
  }
  return null
}

export async function hostedStartFailure(
  rpc: HostedSessionRpc,
  key: string,
  vendor: VendorId,
  launchedAt?: number,
): Promise<{ readonly reason?: string; readonly failure?: EngineStartFailure }> {
  try {
    const peek = await rpc.request<PtyPeekResult>("pty.peek", {
      key,
      ...(launchedAt ? { sinceOffset: launchedAt } : {}),
    })
    const raw = Buffer.from(peek.data, "base64").toString("utf8")
    const tail = plainTail(raw, peek.cols)
    const code = engineExitCodeFromTail(tail)
    if (code === null) {
      const last = tail.findLast((row) => row.trim().length > 0)?.trim()
      return last ? { reason: last.slice(0, 200) } : {}
    }
    if (launchedAt !== undefined && !readPtyExitRecords()[`${key}#engine`])
      recordEngineExit({
        key,
        vendor,
        pid: null,
        at: new Date().toISOString(),
        tail: raw,
        cols: peek.cols,
        atStart: true,
      })
    const failure =
      engineExitFailure(vendor, { code, signal: null, tail, ...(launchedAt === undefined ? {} : { atStart: true }) }) ??
      engineStartFailure(vendor, code, tail)
    return { failure, reason: startFailureText(failure) }
  } catch {
    return {}
  }
}

export async function pastePromptWhenEngineUp(
  rpc: HostedSessionRpc,
  key: string,
  engineBin: string | undefined,
  prompt: FirstPrompt,
  opts: PasteFirstMessageOptions = {},
): Promise<PromptWriteOutcome | null> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const engine = await awaitEngineProcess(rpc, key, engineBin, opts)
  if (engine !== null) {
    if (!(await awaitPasteReady(rpc, key, { timeoutMs: opts.pasteReadyTimeoutMs, sleep }))) {
      await sleep(opts.settleMs ?? FIRST_MESSAGE_SETTLE_MS)
    }
    const timeoutMs = opts.timeoutMs ?? FIRST_MESSAGE_ENGINE_TIMEOUT_MS
    const vendor = engine.vendor ?? opts.vendor
    const engineUp = async () => (await enginePresence(engine.pid, engineBin, opts.snapshot)).kind !== "none"
    await awaitEngineInput(rpc, key, vendor, {
      starting: true,
      engineUp,
      launchedAt: opts.launchedAt,
      timeoutMs,
      menuTimeoutMs: opts.menuTimeoutMs ?? timeoutMs,
      intervalMs: opts.intervalMs ?? FIRST_MESSAGE_POLL_INTERVAL_MS,
      sleep,
    })
    if (!(await engineUp())) return null
    try {
      return await writeHostedPromptIfLive(rpc, key, typeof prompt === "string" ? prompt : prompt.text, {
        ...opts,
        engineBin,
        vendor,
        images: typeof prompt === "string" ? undefined : prompt.images,
      })
    } catch (err) {
      if (engineGone(err)) return null
      throw err
    }
  }
  return null
}
