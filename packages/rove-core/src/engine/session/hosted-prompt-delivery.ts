import type { EngineCapabilities } from "@sma1lboy/rove-core/types/engine.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  ENGINE_NOT_RUNNING,
  ENGINE_PROBE_FAILED,
  PTY_WRITE_FAILED,
  type PtyPeekResult,
  TYPED_NOT_SENT,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { spillPromptText } from "../../lib/node/attachments.ts"
import { ApiError } from "../../lib/pure/api-error.ts"
import { sessionProtocol } from "../core/engine-presets.ts"
import { engineSpec } from "../core/engine-spec.ts"
import { hasEngineInput } from "../screen/screen-input.ts"
import { withHostDelivery } from "./delivery-lock.ts"
import { pasteImages } from "./first-prompt.ts"
import type { PsSnapshot } from "./foreground.ts"
import {
  awaitEngineInput,
  engineWorking,
  hostedScreen,
  inputBoxShown,
  refuseUnclearInput,
} from "./hosted-screen-readiness.ts"
import { type HostedSessionRpc, listHostedSessionsOrNull, writeHosted } from "./hosted-session-host.ts"
import {
  PASTE_READY_POLL_MS,
  PASTE_READY_TIMEOUT_MS,
  bracketedPasteActive,
  encodePaste,
  pastedLineCount,
} from "./paste-readiness.ts"
import { type EnginePresence, enginePresence, noEngineMessage } from "./session-engine-presence.ts"
import { squash, untilTypedTextSeen } from "./typed-text-seen.ts"

export interface HostedPromptDeliveryOpts {
  readonly images?: readonly string[]
  readonly vendor?: VendorId | null
  readonly engineBin?: string | readonly string[]
  readonly snapshot?: PsSnapshot
  readonly pasteReadyTimeoutMs?: number
  readonly guarded?: boolean
}

export interface PromptWriteOutcome {
  readonly bytes: number
  readonly ready: boolean
  readonly confirmed: boolean
}

const CONFIRM_TAIL_CHARS = 24
const CONFIRM_TIMEOUT_MS = 2_000
const CONFIRM_POLL_MS = 100
const QUEUED_OFFER_WAIT_MS = 1_500

async function confirmPromptLanded(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  sinceOffset: number,
): Promise<boolean> {
  const tail = squash(prompt).slice(-CONFIRM_TAIL_CHARS)
  if (tail.length === 0) return false
  const deadline = Date.now() + CONFIRM_TIMEOUT_MS
  for (;;) {
    const peek = await rpc.request<PtyPeekResult>("pty.peek", { key, sinceOffset })
    if (!peek.alive) return false
    if (squash(Buffer.from(peek.data, "base64").toString("utf8")).includes(tail)) return true
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_POLL_MS))
  }
}

async function writeAndConfirm(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  sinceOffset: number,
  opts?: HostedPromptDeliveryOpts,
): Promise<PromptWriteOutcome | null> {
  const ready = await awaitPasteReady(rpc, key, { timeoutMs: opts?.pasteReadyTimeoutMs })
  const sent = await writeHostedPrompt(rpc, key, prompt, { ...opts, ready })
  if (!sent) return null
  const confirmed = await confirmPromptLanded(rpc, key, sent.sent, sinceOffset)
  return { bytes: sent.bytes, ready, confirmed }
}

export async function writeHostedPromptIfLive(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  opts?: HostedPromptDeliveryOpts,
): Promise<PromptWriteOutcome | null> {
  const peek = await rpc.request<PtyPeekResult>("pty.peek", { key })
  if (!peek.alive) return null
  return writeAndConfirm(rpc, key, prompt, peek.offset, opts)
}

export async function awaitPasteReady(
  rpc: HostedSessionRpc,
  key: string,
  opts: { readonly timeoutMs?: number; readonly sleep?: (ms: number) => Promise<void> } = {},
): Promise<boolean> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const deadline = Date.now() + (opts.timeoutMs ?? PASTE_READY_TIMEOUT_MS)
  for (;;) {
    const peek = await rpc.request<PtyPeekResult>("pty.peek", { key, preamble: true })
    if (!peek.alive) return false
    if (bracketedPasteActive(Buffer.from(peek.data, "base64").toString("latin1"))) return true
    if (Date.now() >= deadline) return false
    await sleep(PASTE_READY_POLL_MS)
  }
}

async function typeInto(rpc: HostedSessionRpc, key: string, data: string, left: boolean) {
  try {
    return await writeHosted(rpc, key, data)
  } catch (err) {
    const refused = err instanceof Error && err.name === PTY_WRITE_FAILED
    const unreached = err instanceof Error && "code" in err && (err.code === "ENOENT" || err.code === "ECONNREFUSED")
    if ((refused || unreached) && !left) throw err
    const [taskId, tabId] = key.split("::")
    if (!refused)
      throw new ApiError(
        `the terminal connection was lost while typing into ${key}, so this message may or may not have arrived`,
        "UNCONFIRMED",
        { taskId, tabId, hint: "look at the session before sending the message again" },
      )
    throw new ApiError(
      `the message is typed into the input box of ${key}, but pressing Enter failed, so it was not sent`,
      TYPED_NOT_SENT,
      { taskId, tabId, hint: "press Enter in that session; sending the message again would add a second copy" },
    )
  }
}

function engineWatch(rpc: HostedSessionRpc, key: string, opts: HostedPromptDeliveryOpts) {
  const look = async (): Promise<EnginePresence | { readonly kind: "closed" }> => {
    const sessions = await listHostedSessionsOrNull(rpc)
    const session = sessions?.find((row) => row.key === key)
    if (sessions && !session?.alive) return { kind: "closed" }
    return session?.pid ? enginePresence(session.pid, opts.engineBin, opts.snapshot) : { kind: "unknown" }
  }
  let vendor = opts.vendor
  const learnVendor = async () => {
    if (hasEngineInput(sessionProtocol(vendor ?? undefined))) return vendor
    const found = await look()
    if (found.kind === "engine") vendor = found.vendor ?? vendor
    return vendor
  }
  const [taskId, tabId] = key.split("::")
  const requireUp = async (typed: boolean) => {
    const { kind } = await look()
    if (kind === "engine" || kind === "closed" || (kind === "unknown" && (await inputBoxShown(rpc, key, vendor))))
      return
    if (kind === "none")
      throw new ApiError(
        typed
          ? `the engine in ${tabId} of task ${taskId} exited while the message was being typed; Enter was not pressed, so it was not sent`
          : noEngineMessage(`${tabId} of task ${taskId}`),
        ENGINE_NOT_RUNNING,
        { taskId, tabId, hint: "start the session again, then send the message again" },
      )
    throw new ApiError(
      typed
        ? `the message is typed into ${key}, but Rove could not tell whether its engine is still running, so Enter was not pressed`
        : `not sent: Rove could not tell whether the engine in ${tabId} of task ${taskId} is still running, and its input box is not on screen`,
      typed ? TYPED_NOT_SENT : ENGINE_PROBE_FAILED,
      { taskId, tabId, hint: "look at the session's terminal, then send again" },
    )
  }
  return { up: async () => (await look()).kind !== "none", requireUp, learnVendor }
}

async function moveQueuedIntoTurn(
  rpc: HostedSessionRpc,
  key: string,
  { offer, key: press }: NonNullable<EngineCapabilities["queuedPromptNow"]>,
): Promise<void> {
  const deadline = Date.now() + QUEUED_OFFER_WAIT_MS
  while (Date.now() < deadline) {
    const screen = await hostedScreen(rpc, key)
    if (screen === null) return
    if (squash(screen).includes(squash(offer))) return void (await writeHosted(rpc, key, press))
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_POLL_MS))
  }
}

export async function writeHostedPrompt(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  opts?: HostedPromptDeliveryOpts & { readonly ready?: boolean },
): Promise<{ readonly bytes: number; readonly sent: string } | null> {
  const bracketed = opts?.ready ?? (await awaitPasteReady(rpc, key))
  const engine = engineWatch(rpc, key, opts ?? {})
  const vendor = await engine.learnVendor()
  const capabilities = vendor ? engineSpec(vendor).capabilities : undefined
  const prepared = capabilities?.preparePromptSubmission?.(prompt) ?? prompt
  await awaitEngineInput(rpc, key, vendor, { engineUp: engine.up })
  return withHostDelivery(key, async () => {
    await awaitEngineInput(rpc, key, vendor, { engineUp: engine.up, timeoutMs: 0 })
    await engine.requireUp(false)
    if (opts?.guarded) await refuseUnclearInput(rpc, key, vendor, bracketed)
    const menuLines = capabilities?.pasteMenuLines
    const sent =
      prepared && menuLines !== undefined && pastedLineCount(prepared) >= menuLines
        ? spillPromptText(prepared)
        : prepared
    const data = encodePaste(sent, bracketed)
    let bytes = sent ? Buffer.byteLength(data) : 0
    if (opts?.images?.length) {
      if (!bracketed || capabilities?.firstPromptImages?.kind !== "paste")
        throw new Error("Engine not ready for image paste")
      bytes += await pasteImages(rpc, key, opts.images, capabilities.firstPromptImages.ready)
      await engine.requireUp(true)
    }
    const plain = bracketed && !opts?.images?.length
    const before = plain ? (await listHostedSessionsOrNull(rpc))?.find((row) => row.key === key)?.totalBytes : undefined
    const typed = sent ? await typeInto(rpc, key, data, Boolean(opts?.images?.length)) : undefined
    if (typed === false) return null
    await untilTypedTextSeen(rpc, key, sent, before)
    if (typed === undefined && (await rpc.request<PtyPeekResult>("pty.peek", { key })).alive === false) return null
    await engine.requireUp(true)
    const queues = capabilities?.queuedPromptNow
    const busy = queues !== undefined && (await engineWorking(rpc, key, vendor))
    const entered = await typeInto(rpc, key, `${capabilities?.beforePromptSubmit ?? ""}\r`, true)
    if (entered === false) return null
    if (busy) await moveQueuedIntoTurn(rpc, key, queues).catch(() => {})
    return { bytes, sent }
  })
}

export const deliverToHostedKey = writeHostedPromptIfLive
