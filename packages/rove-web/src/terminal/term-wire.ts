import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { isMachineAway } from "../machines/machine-away.ts"
import type { Notice } from "./term-contract.ts"

type Base64Uint8Array = Uint8ArrayConstructor & {
  fromBase64?(base64: string): Uint8Array<ArrayBuffer>
}

export function decode(base64: string): Uint8Array<ArrayBuffer> {
  const fromBase64 = (Uint8Array as Base64Uint8Array).fromBase64
  if (typeof fromBase64 === "function") return fromBase64.call(Uint8Array, base64)
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

export function streamPayload(data: unknown): { stream: string; data?: string; code?: number | null } | null {
  if (!data || typeof data !== "object" || !("stream" in data) || typeof data.stream !== "string") return null
  return {
    stream: data.stream,
    ...("data" in data && typeof data.data === "string" ? { data: data.data } : {}),
    ...("code" in data && (typeof data.code === "number" || data.code === null) ? { code: data.code } : {}),
  }
}

const ACK_BATCH_CHARS = 64 * 1024
const ACK_IDLE_MS = 20

export interface TermAcks {
  parsed(chars: number): void
  dispose(): void
}

export function createAcks(send: (chars: number) => void): TermAcks {
  let pending = 0
  let timer: number | null = null
  const flush = () => {
    if (timer !== null) window.clearTimeout(timer)
    timer = null
    if (pending > 0) send(pending)
    pending = 0
  }
  return {
    parsed(chars) {
      pending += chars
      if (pending >= ACK_BATCH_CHARS) flush()
      else timer ??= window.setTimeout(flush, ACK_IDLE_MS)
    },
    dispose() {
      if (timer !== null) window.clearTimeout(timer)
      timer = null
      pending = 0
    },
  }
}

const RIS = new Uint8Array([0x1b, 0x63])

export function withReset(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(RIS.length + bytes.length)
  out.set(RIS)
  out.set(bytes, RIS.length)
  return out
}

export function createResizeSender(
  client: { request(op: string, args: Record<string, unknown>): Promise<unknown> },
  getStream: () => string | null,
  isAlive: () => boolean,
) {
  let timer: number | null = null
  let claimedAt = 0
  const send = (cols: number, rows: number) => {
    const stream = getStream()
    if (stream && isAlive()) void client.request("term.resize", { stream, cols, rows }).catch(() => {})
  }
  return {
    claim(cols: number, rows: number) {
      if (!getStream() || !isAlive()) return
      claimedAt = Date.now()
      send(cols, rows)
    },
    claimIfStale(cols: number, rows: number) {
      if (Date.now() - claimedAt > 1000) this.claim(cols, rows)
    },
    schedule(cols: number, rows: number) {
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => send(cols, rows), 80)
    },
    dispose() {
      if (timer !== null) window.clearTimeout(timer)
    },
  }
}

export interface AttachReply {
  stream: string
  alive: boolean
  restored?: boolean
  replay: string
  cols?: number
  rows?: number
}

export function noticeForAttach(res: AttachReply): Notice {
  return res.alive ? { kind: "none" } : res.restored ? { kind: "restored" } : { kind: "exited", code: null }
}

export function noticeForAttachError(err: unknown): Notice | null {
  if (err instanceof BridgeRequestError && err.code === "TAB_NOT_LIVE") return { kind: "notLive" }
  if (err instanceof BridgeRequestError && err.code === "NOT_CONNECTED") return null
  return { kind: "failed", message: err instanceof Error ? err.message : String(err), away: isMachineAway(err) }
}

export function bindTermStreamEvents(d: {
  client: BridgeClient
  expected: string
  onData: (bytes: Uint8Array, chars: number) => void
  onReset: (replay: string) => void
  onExit: (code: number | null) => void
}): () => void {
  const offData = d.client.on("term.data", (raw) => {
    const p = streamPayload(raw)
    if (p?.data && p.stream === d.expected) d.onData(decode(p.data), p.data.length)
  })
  const offReset = d.client.on("term.reset", (raw) => {
    const p = resetPayload(raw)
    if (p && p.stream === d.expected) d.onReset(p.replay)
  })
  const offExit = d.client.on("term.exit", (raw) => {
    const p = streamPayload(raw)
    if (p && p.stream === d.expected) d.onExit(p.code ?? null)
  })
  return () => {
    offData()
    offExit()
    offReset()
  }
}

export function requestTermAttach(
  client: BridgeClient,
  opts: { readonly taskId: string; readonly tabId: string; readonly leafId?: string },
  cols: number,
  rows: number,
): Promise<AttachReply> {
  return client.request<AttachReply>("term.attach", {
    taskId: opts.taskId,
    tabId: opts.tabId,
    ...(opts.leafId && opts.leafId !== "leaf-1" ? { leafId: opts.leafId } : {}),
    cols,
    rows,
    acks: true,
  })
}

export function resetPayload(data: unknown): { stream: string; replay: string } | null {
  if (!data || typeof data !== "object" || !("stream" in data) || !("replay" in data)) return null
  return typeof data.stream === "string" && typeof data.replay === "string"
    ? { stream: data.stream, replay: data.replay }
    : null
}
