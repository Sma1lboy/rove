import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  PTY_WRITE_FAILED,
  type PtyPeekResult,
  TYPED_NOT_SENT,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { ApiError } from "../../lib/pure/api-error.ts"
import { engineSpec } from "../core/engine-spec.ts"
import { withDeliveryLock } from "./delivery-lock.ts"
import { pasteImages } from "./first-prompt.ts"
import { type HostedSessionRpc, writeHosted } from "./hosted-session-host.ts"
import { PASTE_READY_POLL_MS, PASTE_READY_TIMEOUT_MS, bracketedPasteActive, encodePaste } from "./paste-readiness.ts"

const SUBMIT_DELAY_MS = 150

export interface HostedPromptDeliveryOpts {
  readonly images?: readonly string[]
  readonly vendor?: VendorId | null
  readonly pasteReadyTimeoutMs?: number
}

export interface PromptWriteOutcome {
  readonly bytes: number
  readonly ready: boolean
  readonly confirmed: boolean
}

const CONFIRM_TAIL_CHARS = 24
const CONFIRM_TIMEOUT_MS = 2_000
const CONFIRM_POLL_MS = 100

function flatten(text: string): string {
  return text.replace(/\s+/g, " ")
}

async function confirmPromptLanded(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  sinceOffset: number,
): Promise<boolean> {
  const tail = flatten(prompt).trim().slice(-CONFIRM_TAIL_CHARS)
  if (tail.length === 0) return false
  const deadline = Date.now() + CONFIRM_TIMEOUT_MS
  for (;;) {
    const peek = await rpc.request<PtyPeekResult>("pty.peek", { key, sinceOffset })
    if (!peek.alive) return false
    if (flatten(Buffer.from(peek.data, "base64").toString("utf8")).includes(tail)) return true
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
  const sent = await writeHostedPrompt(rpc, key, prompt, { ready, vendor: opts?.vendor, images: opts?.images })
  if (!sent) return null
  const confirmed = await confirmPromptLanded(rpc, key, prompt, sinceOffset)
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

export async function writeHostedPrompt(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  opts?: HostedPromptDeliveryOpts & { readonly ready?: boolean },
): Promise<{ readonly bytes: number } | null> {
  const bracketed = opts?.ready ?? (await awaitPasteReady(rpc, key))
  const capabilities = opts?.vendor ? engineSpec(opts.vendor).capabilities : undefined
  const prepared = capabilities?.preparePromptSubmission?.(prompt)
  const data = encodePaste(prepared ?? prompt, bracketed)
  let bytes = prompt ? Buffer.byteLength(data) : 0
  return withDeliveryLock(key, async () => {
    if (opts?.images?.length) {
      if (!bracketed || capabilities?.firstPromptImages?.kind !== "paste")
        throw new Error("Engine not ready for image paste")
      bytes += await pasteImages(rpc, key, opts.images, capabilities.firstPromptImages.ready)
    }
    const typed = prompt ? await typeInto(rpc, key, data, Boolean(opts?.images?.length)) : undefined
    if (typed === false) return null
    await new Promise((resolve) => setTimeout(resolve, SUBMIT_DELAY_MS))
    if (typed === undefined && (await rpc.request<PtyPeekResult>("pty.peek", { key })).alive === false) return null
    const sent = await typeInto(rpc, key, `${capabilities?.beforePromptSubmit ?? ""}\r`, true)
    return sent === false ? null : { bytes }
  })
}

export const deliverToHostedKey = writeHostedPromptIfLive
