import { constants } from "node:fs"
import { open } from "node:fs/promises"
import { isObject } from "../lib/is-object.ts"
import { MAX_JSONL_LINE_CHARS } from "./file-bounds.ts"

const CHUNK = 64 * 1024
const MAX_LINE_BYTES = MAX_JSONL_LINE_CHARS * 3

export const STOP = Symbol("stop")

const scans = new WeakMap<object, Map<string, { stamp: string; value: unknown }>>()

export interface TailScan<T> {
  readonly value: T | undefined
  readonly bytesRead: number
}

export async function scanJsonlFromEnd<T>(
  path: string,
  pick: (record: Record<string, unknown>) => T | typeof STOP | undefined,
): Promise<TailScan<T>> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile()) return { value: undefined, bytesRead: 0 }
    const stamp = [info.dev, info.ino, info.size, info.mtimeMs].join(":")
    const byPath = scans.get(pick) ?? new Map<string, { stamp: string; value: unknown }>()
    scans.set(pick, byPath)
    const cached = byPath.get(path)
    if (cached?.stamp === stamp) return { value: cached.value as T | undefined, bytesRead: 0 }
    const scan = await walk(info.size)
    byPath.delete(path)
    byPath.set(path, { stamp, value: scan.value })
    const oldest = byPath.keys().next().value
    if (byPath.size > 64 && oldest !== undefined) byPath.delete(oldest)
    return scan
  } finally {
    await file.close()
  }

  async function walk(size: number): Promise<TailScan<T>> {
    let pos = size
    let bytesRead = 0
    let carry: Buffer | null = Buffer.alloc(0)
    while (pos > 0) {
      const start = Math.max(0, pos - CHUNK)
      const chunk = Buffer.allocUnsafe(pos - start)
      const { bytesRead: got } = await file.read(chunk, 0, chunk.length, start)
      if (got !== chunk.length) break
      bytesRead += got
      pos = start
      let buf: Buffer
      if (carry) buf = carry.length ? Buffer.concat([chunk, carry]) : chunk
      else {
        const newline = chunk.lastIndexOf(10)
        if (newline < 0) continue
        buf = chunk.subarray(0, newline)
      }
      let end = buf.length
      while (end > 0) {
        const nl = buf.lastIndexOf(10, end - 1)
        if (nl < 0) break
        const found = visit(buf.subarray(nl + 1, end))
        if (found !== undefined) return { value: found === STOP ? undefined : found, bytesRead }
        end = nl
      }
      const head = buf.subarray(0, end)
      if (pos === 0) {
        const found = visit(head)
        if (found !== undefined) return { value: found === STOP ? undefined : found, bytesRead }
      }
      carry = head.length > MAX_LINE_BYTES ? null : Buffer.from(head)
    }
    return { value: undefined, bytesRead }
  }

  function visit(line: Buffer): T | typeof STOP | undefined {
    if (line.length === 0 || line.length > MAX_LINE_BYTES) return
    let parsed: unknown
    try {
      parsed = JSON.parse(line.toString("utf8"))
    } catch {
      return
    }
    return isObject(parsed) ? pick(parsed) : undefined
  }
}
