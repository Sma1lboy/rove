import { constants } from "node:fs"
import { open } from "node:fs/promises"
import type { Message } from "../types/engine.ts"
import { MAX_JSONL_LINE_CHARS } from "./file-bounds.ts"

export interface HistoryPos {
  readonly id: number
  readonly line: number
}

export interface HistoryRange {
  readonly limit: number
  readonly before?: HistoryPos
  readonly from?: HistoryPos
  readonly readBudget?: number
  readonly match?: string
}

export interface HistoryWindow {
  readonly messages: readonly Message[]
  readonly ids: readonly number[]
  readonly lines: readonly number[]
  readonly first: HistoryPos
  readonly next: HistoryPos
  readonly hasOlder: boolean
  readonly total?: number
  readonly limited?: boolean
  readonly bytesRead?: number
}

export interface JsonlFold<S> {
  readonly initial: () => S
  readonly step: (line: string, state: S) => S
  readonly messages: (state: S) => readonly Message[]
}

const CHUNK = 256 * 1024
const MAX_REGION = 64 * 1024 * 1024
const MAX_LINE_BYTES = MAX_JSONL_LINE_CHARS * 3

export function fullHistory(messages: readonly Message[], range?: HistoryRange): HistoryWindow {
  const ids = messages.map((_, i) => i)
  const keep = (id: number) => (range?.before ? id < range.before.id : range?.from ? id >= range.from.id : true)
  const kept = ids.filter(keep)
  return {
    messages: kept.map((i) => messages[i] as Message),
    ids: kept,
    lines: kept,
    first: { id: 0, line: 0 },
    next: { id: messages.length, line: messages.length },
    hasOlder: false,
    total: messages.length,
  }
}

export async function readJsonlWindow<S>(
  path: string,
  fold: JsonlFold<S>,
  range: HistoryRange,
): Promise<HistoryWindow> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  let bytesRead = 0
  const read = async (start: number, end: number) => {
    const bytes = Buffer.allocUnsafe(end - start)
    let used = 0
    while (used < bytes.length) {
      const { bytesRead: got } = await file.read(bytes, used, bytes.length - used, start + used)
      if (!got) throw new Error("Transcript shrank during read")
      used += got
    }
    bytesRead += used
    return bytes
  }
  try {
    const info = await file.stat()
    if (!info.isFile()) throw new Error("Transcript is not a regular file")
    const size = info.size
    const pos = range.from ?? range.before
    if (pos && pos.line > size) throw new Error("Transcript shrank")
    const window = range.from
      ? await forward(range.from, size)
      : range.before
        ? await backward(await lineEnd(range.before.line, size), range.before, undefined)
        : await backward(size, undefined, await completeEnd(size))
    return { ...window, bytesRead }
  } finally {
    await file.close()
  }

  async function forward(from: HistoryPos, size: number) {
    let line = from.line
    let span = CHUNK
    for (;;) {
      const end = Math.min(size, line + span)
      const bytes = await read(line, end)
      const stop = bytes.lastIndexOf(10) + 1
      if (stop === 0 && end < size && span > MAX_LINE_BYTES) {
        line = await lineEnd(line, size)
        span = CHUNK
        continue
      }
      const body = end >= size ? bytes : bytes.subarray(0, stop)
      const region = foldLines(splitLines(body, line), (id) => id >= from.id)
      const capped = span >= MAX_REGION
      if (region.messages.length >= range.limit || end >= size || capped || spent(end - line, region)) {
        const next = line + stop
        return { ...region, first: from, next: { id: next, line: next }, hasOlder: from.line > 0, limited: capped }
      }
      span *= 2
    }
  }

  async function backward(end: number, before: HistoryPos | undefined, written = end) {
    const lines: Line[] = []
    let pos = end
    let carry: Buffer | null = Buffer.alloc(0)
    let held = 0
    let seen = end
    let target = range.limit
    let checkAt = range.readBudget ?? MAX_REGION
    for (;;) {
      if (pos > 0) {
        const start = Math.max(0, pos - CHUNK)
        const chunk = await read(start, pos)
        pos = start
        let buf: Buffer
        if (carry) buf = carry.length ? Buffer.concat([chunk, carry]) : chunk
        else {
          const nl = chunk.lastIndexOf(10)
          buf = nl < 0 ? Buffer.alloc(0) : chunk.subarray(0, nl + 1)
          if (nl < 0 && pos > 0) continue
        }
        const found = splitLines(buf, start)
        const head = pos > 0 ? found.shift() : undefined
        if (found[0]) seen = found[0].start
        for (let i = found.length - 1; i >= 0; i--) if (wanted(found[i] as Line)) lines.push(found[i] as Line)
        held += buf.length - (head?.text.length ?? 0)
        carry = head && head.text.length > MAX_LINE_BYTES ? null : (head?.text ?? Buffer.alloc(0))
        if (head && carry && buf === chunk) carry = Buffer.from(carry)
      }
      if (lines.length < target && held < checkAt && pos > 0 && held < MAX_REGION) continue
      const region = foldLines([...lines].reverse(), (id) => !before || id < before.id)
      if (region.messages.length >= range.limit || pos === 0 || held >= MAX_REGION || spent(held, region)) {
        const first = seen
        return {
          ...region,
          first: { id: first, line: first },
          next: { id: written, line: written },
          hasOlder: first > 0,
          limited: held >= MAX_REGION,
        }
      }
      target *= 2
      checkAt = Math.max(checkAt, held * 2)
    }
  }

  function wanted(line: Line) {
    return (
      !range.match ||
      (line.text.length <= MAX_LINE_BYTES && line.text.toString("utf8").toLowerCase().includes(range.match))
    )
  }

  function spent(bytes: number, region: { readonly messages: readonly Message[] }) {
    return range.readBudget !== undefined && bytes >= range.readBudget && (region.messages.length > 0 || !!range.match)
  }

  async function completeEnd(size: number) {
    for (let end = size; end > 0; ) {
      const start = Math.max(0, end - CHUNK)
      const nl = (await read(start, end)).lastIndexOf(10)
      if (nl >= 0) return start + nl + 1
      end = start
    }
    return 0
  }

  async function lineEnd(line: number, size: number) {
    for (let start = line; start < size; start += CHUNK) {
      const nl = (await read(start, Math.min(size, start + CHUNK))).indexOf(10)
      if (nl >= 0) return start + nl + 1
    }
    return size
  }

  function foldLines(lines: readonly Line[], keep: (id: number) => boolean) {
    let state = fold.initial()
    const ids: number[] = []
    const starts: number[] = []
    for (const { start, text } of lines) {
      if (text.length > MAX_LINE_BYTES) continue
      if (!wanted({ start, text })) continue
      const before = fold.messages(state).length
      state = fold.step(text.toString("utf8"), state)
      for (let k = 0; k < fold.messages(state).length - before; k++) {
        ids.push(start + k)
        starts.push(start)
      }
    }
    const all = fold.messages(state)
    const kept = ids.flatMap((id, i) => (keep(id) ? [i] : []))
    return {
      messages: kept.map((i) => all[i] as Message),
      ids: kept.map((i) => ids[i] as number),
      lines: kept.map((i) => starts[i] as number),
    }
  }
}

interface Line {
  readonly start: number
  readonly text: Buffer
}

function splitLines(bytes: Buffer, base: number): Line[] {
  const out: Line[] = []
  for (let at = 0; at < bytes.length; ) {
    const nl = bytes.indexOf(10, at)
    const stop = nl < 0 ? bytes.length : nl
    out.push({ start: base + at, text: bytes.subarray(at, stop) })
    at = stop + 1
  }
  return out
}
