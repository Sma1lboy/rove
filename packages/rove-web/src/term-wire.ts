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

export function resetPayload(data: unknown): { stream: string; replay: string } | null {
  if (!data || typeof data !== "object" || !("stream" in data) || !("replay" in data)) return null
  return typeof data.stream === "string" && typeof data.replay === "string"
    ? { stream: data.stream, replay: data.replay }
    : null
}
