import { BridgeRequestError } from "../bridge.ts"
import { bytesOf } from "./artifact.ts"

export const PART_BYTES = 1024 * 1024
const MAX_RESTARTS = 2

export type FileSource = { readonly taskId: string; readonly path: string }

export interface FilePartReply {
  readonly mime: string
  readonly size: number
  readonly offset: number
  readonly version: string
  readonly base64: string
}

export interface FileParts {
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly mime: string
  readonly size: number
  readonly version: string
  readonly whole: boolean
}

interface PartClient {
  request<T>(op: string, args?: Record<string, unknown>): Promise<T>
}

export const partsUnsupported = (err: unknown): boolean =>
  err instanceof BridgeRequestError && (err.code === "UNKNOWN_OP" || err.code === "UNKNOWN_VERB")

export async function readFileParts(
  client: PartClient,
  source: FileSource,
  opts: {
    readonly maxBytes: number
    readonly signal?: AbortSignal
    readonly onProgress?: (read: number, total: number) => void
  },
): Promise<FileParts> {
  for (let restarts = 0; ; restarts++) {
    const read = await readOnce(client, source, opts)
    if (read) return read
    if (restarts === MAX_RESTARTS) throw new Error("the file keeps changing while it is read")
  }
}

async function readOnce(
  client: PartClient,
  source: FileSource,
  { maxBytes, signal, onProgress }: Parameters<typeof readFileParts>[2],
): Promise<FileParts | null> {
  const ask = async (offset: number, length: number) => {
    signal?.throwIfAborted()
    const part = await client.request<FilePartReply>("file.part", { ...source, offset, length })
    signal?.throwIfAborted()
    return part
  }
  const first = await ask(0, Math.min(PART_BYTES, maxBytes))
  const { mime, size, version } = first
  const bytes = new Uint8Array(Math.min(size, maxBytes))
  let at = 0
  for (let part = first; ; part = await ask(at, Math.min(PART_BYTES, bytes.length - at))) {
    const chunk = bytesOf(part.base64)
    if (part.version !== version || (chunk.length === 0 && at < bytes.length)) return null
    bytes.set(chunk, at)
    at += chunk.length
    onProgress?.(at, bytes.length)
    if (at >= bytes.length) return { bytes, mime, size, version, whole: at >= size }
  }
}
