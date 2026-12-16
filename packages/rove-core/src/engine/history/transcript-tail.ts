import { constants } from "node:fs"
import { open } from "node:fs/promises"
import { isObject } from "../../lib/pure/is-object.ts"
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
  pick: (record: Record<string, unknown>, offset: number) => T | typeof STOP | undefined,
  needles?: readonly string[],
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
        const found = visit(buf.subarray(nl + 1, end), pos + nl + 1)
        if (found !== undefined) return { value: found === STOP ? undefined : found, bytesRead }
        end = nl
      }
      const head = buf.subarray(0, end)
      if (pos === 0) {
        const found = visit(head, 0)
        if (found !== undefined) return { value: found === STOP ? undefined : found, bytesRead }
      }
      carry = head.length > MAX_LINE_BYTES ? null : Buffer.from(head)
    }
    return { value: undefined, bytesRead }
  }

  function visit(line: Buffer, offset: number): T | typeof STOP | undefined {
    if (line.length === 0 || line.length > MAX_LINE_BYTES || (needles && !needles.some((n) => line.includes(n)))) return
    let parsed: unknown
    try {
      parsed = JSON.parse(line.toString("utf8"))
    } catch {
      return
    }
    return isObject(parsed) ? pick(parsed, offset) : undefined
  }
}

export interface JsonlFollow<S> {
  readonly start: (path: string) => Promise<number>
  readonly initial: (path: string) => S
  readonly step: (state: S, line: Buffer, offset: number) => void
}

export interface Followed<S> {
  readonly state: S
  readonly mtimeMs: number
  readonly bytesRead: number
}

interface FollowEntry<S> {
  readonly dev: number
  readonly ino: number
  readonly pos: number
  readonly mtimeMs: number
  readonly ctimeMs: number
  readonly pending: Buffer | null
  readonly state: S
}

const FOLLOW_CHUNK = 1024 * 1024

export function followJsonl<S>(follow: JsonlFollow<S>, keep = 32) {
  const cache = new Map<string, FollowEntry<S>>()
  return async (path: string): Promise<Followed<S> | null> => {
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
    try {
      const info = await file.stat()
      if (!info.isFile()) return null
      const hit = cache.get(path)
      cache.delete(path)
      const same = hit && hit.dev === info.dev && hit.ino === info.ino
      if (same && hit.pos === info.size && hit.mtimeMs === info.mtimeMs && hit.ctimeMs === info.ctimeMs) {
        remember(path, hit)
        return { state: hit.state, mtimeMs: info.mtimeMs, bytesRead: 0 }
      }
      const grown = same && info.size > hit.pos
      const state = grown ? hit.state : follow.initial(path)
      let pos = grown ? hit.pos : await follow.start(path)
      let pending = grown ? hit.pending : Buffer.alloc(0)
      let lineAt = pos - (pending?.length ?? 0)
      let bytesRead = 0
      while (pos < info.size) {
        const chunk = Buffer.allocUnsafe(Math.min(FOLLOW_CHUNK, info.size - pos))
        const { bytesRead: got } = await file.read(chunk, 0, chunk.length, pos)
        if (got === 0) break
        bytesRead += got
        let from = 0
        for (let nl = chunk.indexOf(10); nl !== -1 && nl < got; nl = chunk.indexOf(10, from)) {
          if (pending)
            follow.step(
              state,
              pending.length ? Buffer.concat([pending, chunk.subarray(from, nl)]) : chunk.subarray(from, nl),
              lineAt,
            )
          pending = Buffer.alloc(0)
          from = nl + 1
          lineAt = pos + from
        }
        if (pending && from < got) pending = Buffer.concat([pending, chunk.subarray(from, got)])
        if (pending && pending.length > MAX_LINE_BYTES) pending = null
        pos += got
      }
      remember(path, {
        dev: info.dev,
        ino: info.ino,
        pos,
        mtimeMs: info.mtimeMs,
        ctimeMs: info.ctimeMs,
        pending,
        state,
      })
      return { state, mtimeMs: info.mtimeMs, bytesRead }
    } finally {
      await file.close()
    }
  }

  function remember(path: string, entry: FollowEntry<S>) {
    cache.set(path, entry)
    const oldest = cache.keys().next().value
    if (cache.size > keep && oldest !== undefined) cache.delete(oldest)
  }
}

export async function startOfNthLast(
  path: string,
  n: number,
  opens: (record: Record<string, unknown>) => boolean,
  needles?: readonly string[],
): Promise<number> {
  let seen = 0
  const { value } = await scanJsonlFromEnd(
    path,
    (record, offset) => (opens(record) && ++seen >= n ? offset : undefined),
    needles,
  )
  return value ?? 0
}
