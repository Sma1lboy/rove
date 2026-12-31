import { constants } from "node:fs"
import { open, stat } from "node:fs/promises"
import type { Message } from "../../types/engine.ts"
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
  readonly match?: readonly string[]
}

export interface HistoryWindow {
  readonly messages: readonly Message[]
  readonly ids: readonly number[]
  readonly lines: readonly number[]
  readonly places?: readonly number[]
  readonly first: HistoryPos
  readonly next: HistoryPos
  readonly hasOlder: boolean
  readonly total?: number
  readonly limited?: boolean
  readonly bytesRead?: number
}

export interface JsonlFold<S> {
  readonly initial: () => S
  readonly step: (line: string, state: S, at: number) => S
  readonly messages: (state: S) => readonly Message[]
  readonly gap?: (state: S) => number
  readonly open?: (state: S, from: number, to: number) => boolean
}

const CHUNK = 256 * 1024
const MAX_REGION = 64 * 1024 * 1024
const MAX_LINE_BYTES = MAX_JSONL_LINE_CHARS * 3
const MAX_WINDOW_CACHE = 96
const NEAR = 16 * 1024
const MAX_NEAR = 1024 * 1024
const MAX_NEAR_LINES = 4000

interface Line {
  readonly start: number
  readonly text: Buffer
  decoded?: string
}

const windowCache = new Map<string, HistoryWindow>()

function windowCacheKey(path: string, ino: number, mtimeMs: number, size: number, range: HistoryRange): string {
  const before = range.before ? `${range.before.id}:${range.before.line}` : ""
  const from = range.from ? `${range.from.id}:${range.from.line}` : ""
  return `${path}\0${ino}\0${mtimeMs}\0${size}\0${range.limit}\0${before}\0${from}\0${range.readBudget ?? ""}\0${range.match?.join(" ") ?? ""}`
}

function getCachedWindow(key: string): HistoryWindow | undefined {
  const hit = windowCache.get(key)
  if (!hit) return undefined
  windowCache.delete(key)
  windowCache.set(key, hit)
  return hit
}

function setCachedWindow(key: string, value: HistoryWindow): void {
  windowCache.delete(key)
  windowCache.set(key, value)
  if (windowCache.size > MAX_WINDOW_CACHE) {
    const oldest = windowCache.keys().next().value
    if (oldest !== undefined) windowCache.delete(oldest)
  }
}

export function clearJsonlWindowCache(): void {
  windowCache.clear()
}

interface WindowScanContext<S> {
  readonly read: (start: number, end: number) => Promise<Buffer>
  readonly fold: JsonlFold<S>
  readonly range: HistoryRange
}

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

function decodeLine(line: Line): string {
  if (line.decoded === undefined) line.decoded = line.text.toString("utf8")
  return line.decoded
}

function isLineWanted(range: HistoryRange, line: Line): boolean {
  if (!range.match) return true
  if (line.text.length > MAX_LINE_BYTES) return false
  const text = decodeLine(line).toLowerCase()
  return range.match.every((word) => text.includes(word))
}

function isBudgetSpent(range: HistoryRange, bytes: number, region: { readonly messages: readonly Message[] }): boolean {
  return range.readBudget !== undefined && bytes >= range.readBudget && (region.messages.length > 0 || !!range.match)
}

async function completeEnd(read: (start: number, end: number) => Promise<Buffer>, size: number): Promise<number> {
  for (let end = size; end > 0; ) {
    const start = Math.max(0, end - CHUNK)
    const nl = (await read(start, end)).lastIndexOf(10)
    if (nl >= 0) return start + nl + 1
    end = start
  }
  return 0
}

async function lineEnd(
  read: (start: number, end: number) => Promise<Buffer>,
  line: number,
  size: number,
): Promise<number> {
  for (let start = line; start < size; start += CHUNK) {
    const nl = (await read(start, Math.min(size, start + CHUNK))).indexOf(10)
    if (nl >= 0) return start + nl + 1
  }
  return size
}

interface Region {
  readonly messages: readonly Message[]
  readonly ids: readonly number[]
  readonly lines: readonly number[]
  readonly places?: readonly number[]
  readonly unsure: number
  readonly open: boolean
}

function foldLines<S>(
  ctx: WindowScanContext<S>,
  lines: readonly Line[],
  keep: (id: number) => boolean,
  fromStart: boolean,
): Region {
  const { fold, range } = ctx
  let state = fold.initial()
  const ids: number[] = []
  const starts: number[] = []
  const changed = new Map<number, number>()
  for (const line of lines) {
    const { start, text } = line
    if (text.length > MAX_LINE_BYTES) continue
    if (!isLineWanted(range, line)) continue
    const was = fold.messages(state)
    const before = was.length
    state = fold.step(decodeLine(line), state, start)
    const now = fold.messages(state)
    for (let k = 0; k < now.length - before; k++) {
      ids.push(start + k)
      starts.push(start)
    }
    if (range.from && now !== was && keep(start))
      for (let i = before - 1; i >= 0; i--)
        if (!keep(ids[i] as number) && now[i]?.blocks !== was[i]?.blocks) changed.set(i, start)
  }
  const all = fold.messages(state)
  const rows = ids.flatMap((id, i) => {
    const line = changed.get(i)
    return line !== undefined ? [{ i, id: line, line }] : keep(id) ? [{ i, id, line: starts[i] as number }] : []
  })
  if (changed.size > 0) rows.sort((a, b) => a.id - b.id)
  const known = fromStart || !!range.match
  const dropped = ids.findIndex(keep)
  const kept = ids.filter(keep).length
  return {
    messages: rows.map(({ i }) => all[i] as Message),
    ids: rows.map(({ id }) => id),
    lines: rows.map(({ line }) => line),
    ...(changed.size > 0 ? { places: rows.map(({ i }) => ids[i] as number) } : {}),
    unsure: known ? 0 : Math.max(0, (fold.gap?.(state) ?? 0) - (dropped < 0 ? ids.length : dropped)),
    open: !range.match && (fold.open?.(state, kept - range.limit, kept) ?? false),
  }
}

async function linesBefore<S>(ctx: WindowScanContext<S>, line: number, bytes: number) {
  const start = Math.max(0, line - bytes)
  const text = await ctx.read(start, line)
  const nl = start === 0 ? -1 : text.indexOf(10)
  if (start > 0 && nl < 0) return { lines: [], fromStart: false }
  return { lines: splitLines(text.subarray(nl + 1), start + nl + 1), fromStart: start === 0 }
}

const nearEnough = (bytes: number, lines: number): boolean => bytes >= MAX_NEAR || lines >= MAX_NEAR_LINES

async function scanForward<S>(ctx: WindowScanContext<S>, from: HistoryPos, size: number) {
  let line = from.line
  let span = CHUNK
  for (;;) {
    const end = Math.min(size, line + span)
    const bytes = await ctx.read(line, end)
    const stop = bytes.lastIndexOf(10) + 1
    if (stop === 0 && end < size && span > MAX_LINE_BYTES) {
      line = await lineEnd(ctx.read, line, size)
      span = CHUNK
      continue
    }
    const body = splitLines(end >= size ? bytes : bytes.subarray(0, stop), line)
    const fold = (lead: readonly Line[], fromStart: boolean) =>
      foldLines(ctx, [...lead, ...body], (id) => id >= from.id, fromStart)
    let region = fold([], line === 0)
    const capped = span >= MAX_REGION
    if (
      region.messages.length >= ctx.range.limit ||
      end >= size ||
      capped ||
      isBudgetSpent(ctx.range, end - line, region)
    ) {
      let near = 0
      let lead: Awaited<ReturnType<typeof linesBefore>> = { lines: [], fromStart: line === 0 }
      while (region.unsure > 0 && !lead.fromStart && !nearEnough(near, lead.lines.length)) {
        near = near ? near * 4 : NEAR
        lead = await linesBefore(ctx, line, near)
        region = fold(lead.lines, lead.fromStart)
      }
      const next = line + stop
      return { ...region, first: from, next: { id: next, line: next }, hasOlder: from.line > 0, limited: capped }
    }
    span *= 2
  }
}

async function scanBackward<S>(
  ctx: WindowScanContext<S>,
  end: number,
  size: number,
  before: HistoryPos | undefined,
  written = end,
  computeWritten = false,
  inLongLine = false,
) {
  const lines: Line[] = []
  let pos = end
  let carry: Buffer | null = inLongLine ? null : Buffer.alloc(0)
  let held = 0
  const strict = ctx.range.readBudget !== undefined
  const used = () => (strict ? end - pos : held)
  let seen = end
  let target = ctx.range.limit
  let checkAt = ctx.range.readBudget ?? MAX_REGION
  let resolvedWritten: number | undefined = computeWritten ? undefined : written
  let enoughAt: number | undefined
  for (;;) {
    if (pos > 0) {
      const start = Math.max(0, pos - CHUNK)
      const chunk = await ctx.read(start, pos)
      if (resolvedWritten === undefined) {
        const nl = chunk.lastIndexOf(10)
        if (nl >= 0) resolvedWritten = start + nl + 1
      }
      pos = start
      const skipping = !carry && pos > 0 && chunk.lastIndexOf(10) < 0
      if (skipping && !strict) continue
      if (!skipping) {
        let buf: Buffer
        if (carry) buf = carry.length ? Buffer.concat([chunk, carry]) : chunk
        else {
          const nl = chunk.lastIndexOf(10)
          buf = nl < 0 ? Buffer.alloc(0) : chunk.subarray(0, nl + 1)
        }
        const found = splitLines(buf, start)
        const head = pos > 0 ? found.shift() : undefined
        if (found[0]) seen = found[0].start
        for (let i = found.length - 1; i >= 0; i--)
          if (isLineWanted(ctx.range, found[i] as Line)) lines.push(found[i] as Line)
        held += buf.length - (head?.text.length ?? 0)
        carry = head && head.text.length > MAX_LINE_BYTES ? null : (head?.text ?? Buffer.alloc(0))
        if (head && carry && buf === chunk) carry = Buffer.from(carry)
      }
    }
    if (lines.length < target && used() < checkAt && pos > 0 && held < MAX_REGION) continue
    const fold = (after: readonly Line[]) =>
      foldLines(ctx, [...[...lines].reverse(), ...after], (id) => !before || id < before.id, pos === 0)
    let region = fold([])
    if (region.messages.length >= ctx.range.limit) enoughAt ??= used()
    if (
      region.messages.length - region.unsure >= ctx.range.limit ||
      (enoughAt !== undefined && nearEnough(used() - enoughAt, 0)) ||
      pos === 0 ||
      held >= MAX_REGION ||
      isBudgetSpent(ctx.range, used(), region)
    ) {
      let after: readonly Line[] = []
      for (let near = NEAR; before && region.open && !inLongLine; near *= 4) {
        const to = Math.min(size, end + near)
        const bytes = await ctx.read(end, to)
        after = splitLines(to === size ? bytes : bytes.subarray(0, bytes.lastIndexOf(10) + 1), end)
        region = fold(after)
        if (to === size || nearEnough(near, after.length)) break
      }
      const first = carry ? seen : pos
      const nextOff = resolvedWritten !== undefined ? resolvedWritten : pos > 0 ? await completeEnd(ctx.read, pos) : 0
      return {
        ...region,
        first: { id: first, line: first },
        next: { id: nextOff, line: nextOff },
        hasOlder: first > 0,
        limited: held >= MAX_REGION,
      }
    }
    if (enoughAt !== undefined) continue
    const est =
      region.messages.length > 0 ? Math.ceil((lines.length / region.messages.length) * ctx.range.limit * 1.15) : 0
    target = Math.max(target * 2, est)
    checkAt = Math.max(checkAt, used() * 2)
  }
}

export async function readJsonlWindow<S>(
  path: string,
  fold: JsonlFold<S>,
  range: HistoryRange,
): Promise<HistoryWindow> {
  const pre = await stat(path)
  if (!pre.isFile()) throw new Error("Transcript is not a regular file")
  const prePos = range.from ?? range.before
  if (prePos && prePos.line > pre.size) throw new Error("Transcript shrank")
  const preKey = windowCacheKey(path, pre.ino, pre.mtimeMs, pre.size, range)
  const hit = getCachedWindow(preKey)
  if (hit) return { ...hit, bytesRead: 0 }
  if (range.from && range.from.line === pre.size) {
    const empty: HistoryWindow = {
      messages: [],
      ids: [],
      lines: [],
      first: range.from,
      next: { id: pre.size, line: pre.size },
      hasOlder: range.from.line > 0,
      limited: false,
      bytesRead: 0,
    }
    setCachedWindow(preKey, empty)
    return empty
  }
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
  const ctx: WindowScanContext<S> = { read, fold, range }
  try {
    const info = await file.stat()
    if (!info.isFile()) throw new Error("Transcript is not a regular file")
    const size = info.size
    const pos = range.from ?? range.before
    if (pos && pos.line > size) throw new Error("Transcript shrank")
    const key = windowCacheKey(path, info.ino, info.mtimeMs, size, range)
    const cached = key === preKey ? undefined : getCachedWindow(key)
    if (cached) return { ...cached, bytesRead: 0 }
    const window = range.from
      ? await scanForward(ctx, range.from, size)
      : range.before
        ? (await startsLine(read, range.before.line))
          ? await scanBackward(ctx, await lineEnd(read, range.before.line, size), size, range.before, undefined, false)
          : await scanBackward(ctx, range.before.line, size, range.before, range.before.line, false, true)
        : await scanBackward(ctx, size, size, undefined, size, true)
    const { unsure: _unsure, open: _open, ...found } = window
    const result: HistoryWindow = { ...found, bytesRead }
    setCachedWindow(key, result)
    return result
  } finally {
    await file.close()
  }
}

async function startsLine(read: (start: number, end: number) => Promise<Buffer>, line: number): Promise<boolean> {
  return line === 0 || (await read(line - 1, line))[0] === 10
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
