import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { type FileHandle, open } from "node:fs/promises"
import type { Message } from "../types/engine.ts"
import { MAX_ENGINE_FILE_BYTES, MAX_JSONL_LINE_CHARS } from "./file-bounds.ts"

export interface HistoryRange {
  readonly limit: number
  readonly before?: number
  readonly from?: number
}

export interface HistoryWindow {
  readonly messages: readonly Message[]
  readonly offset: number
  readonly total: number
  readonly limited?: boolean
}

type Parse = (raw: string, sessionId: string) => readonly Message[]
type Block = { start: number; end: number; first: number; count: number; hash: string }
type Index = { stamp: string; file: string; size: number; blocks: Block[]; total: number }
const indexes = new Map<string, Index>()
const CHUNK = 256 * 1024
const MAX_LINE_BYTES = MAX_JSONL_LINE_CHARS * 3

async function readBytes(file: FileHandle, start: number, length: number) {
  const bytes = Buffer.allocUnsafe(length)
  let used = 0
  while (used < length) {
    const { bytesRead } = await file.read(bytes, used, length - used, start + used)
    if (!bytesRead) throw new Error("Transcript shrank during read")
    used += bytesRead
  }
  return bytes
}

async function indexFile(
  file: FileHandle,
  size: number,
  stamp: string,
  id: string,
  parse: Parse,
  sid: string,
  previous?: Index,
): Promise<Index> {
  const assumedAppendOnly = previous?.file === id && size >= previous.size
  const blocks: Block[] = assumedAppendOnly ? previous.blocks.slice(0, -1) : []
  const last = blocks.at(-1)
  let total = last ? last.first + last.count : 0
  let start = assumedAppendOnly ? (previous.blocks.at(-1)?.start ?? 0) : 0
  let pending: Buffer[] = []
  for (let pos = start; pos < size; pos += CHUNK) {
    const bytes = await readBytes(file, pos, Math.min(CHUNK, size - pos))
    const next = pos + bytes.length
    let begin = 0
    if (pos > start) {
      const newline = bytes.indexOf(10)
      begin = newline < 0 ? bytes.length : newline + 1
      const end = pos + begin
      if (end - start <= MAX_LINE_BYTES + 1) pending.push(bytes.subarray(0, begin))
      else pending = []
      if (newline < 0 && end < size) continue
      if (pending.length) add(Buffer.concat(pending), start)
      pending = []
      start = end
    }
    const stop = next === size ? bytes.length : bytes.lastIndexOf(10) + 1
    if (stop > begin) {
      add(bytes.subarray(begin, stop), pos + begin)
      start = pos + stop
    }
    if (start < next) pending.push(bytes.subarray(start - pos))
  }
  return { blocks, total, stamp, file: id, size }

  function add(bytes: Buffer, start: number) {
    const hash = createHash("sha256").update(bytes).digest("hex")
    const cached = previous?.blocks[blocks.length]
    const count = cached?.hash === hash ? cached.count : parse(bytes.toString("utf8"), sid).length
    blocks.push({ start, end: start + bytes.length, first: total, count, hash })
    total += count
  }
}

const folds = new Map<string, { id: string; size: number; state: unknown }>()

export async function foldLargeFile<S>(
  path: string,
  initial: () => S,
  fold: (text: string, prev: S) => S,
): Promise<S | undefined> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size <= MAX_ENGINE_FILE_BYTES) return
    const id = [info.dev, info.ino].join(":")
    const cached = folds.get(path)
    const resume = cached?.id === id && info.size >= cached.size
    let size = resume ? cached.size : 0
    let state = resume ? (cached.state as S) : initial()
    while (size < info.size) {
      const bytes = await readBytes(file, size, Math.min(CHUNK, info.size - size))
      const stop = bytes.lastIndexOf(10) + 1
      if (stop) state = fold(bytes.subarray(0, stop).toString("utf8"), state)
      else if (size + bytes.length >= info.size) break
      size += stop || bytes.length
    }
    folds.delete(path)
    folds.set(path, { id, size, state })
    const oldest = folds.keys().next().value
    if (folds.size > 8 && oldest !== undefined) folds.delete(oldest)
    const rest = size < info.size ? (await readBytes(file, size, info.size - size)).toString("utf8") : ""
    return rest.trim() ? fold(rest, state) : state
  } finally {
    await file.close()
  }
}

export function fullHistory(messages: readonly Message[]): HistoryWindow {
  return { messages, offset: 0, total: messages.length }
}

export async function largeHistory(
  path: string,
  sid: string,
  parse: Parse,
  range: HistoryRange = { limit: 50 },
): Promise<HistoryWindow | undefined> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size <= MAX_ENGINE_FILE_BYTES) return
    const id = [info.dev, info.ino, sid].join(":")
    const stamp = [id, info.size, info.ctimeMs, info.mtimeMs].join(":")
    let index = indexes.get(path)
    if (index?.stamp !== stamp) {
      index = await indexFile(file, info.size, stamp, id, parse, sid, index)
      indexes.set(path, index)
      const oldest = indexes.keys().next().value
      if (indexes.size > 8 && oldest !== undefined) indexes.delete(oldest)
    }
    return await readWindow(file, index, parse, sid, range)
  } finally {
    await file.close()
  }
}

async function readWindow(
  file: FileHandle,
  { total, blocks }: Index,
  parse: Parse,
  sid: string,
  range: HistoryRange,
): Promise<HistoryWindow> {
  const forward = range.from !== undefined
  const start = range.from ?? Math.max(0, (range.before ?? total) - range.limit)
  const end = range.before ?? Math.min(total, start + range.limit)
  const selected = blocks.filter((b) => b.count && b.first < end && b.first + b.count > start)
  const messages: Message[] = []
  let budget = MAX_LINE_BYTES
  let limited = false
  for (const block of forward ? selected : selected.reverse()) {
    const length = block.end - block.start
    if (messages.length && length > budget) {
      limited = true
      break
    }
    budget -= length
    const bytes = await readBytes(file, block.start, length)
    const rows = parse(bytes.toString("utf8"), sid).slice(Math.max(0, start - block.first), end - block.first)
    if (forward) messages.push(...rows)
    else messages.unshift(...rows)
  }
  return { messages, offset: forward ? start : end - messages.length, total, limited }
}
