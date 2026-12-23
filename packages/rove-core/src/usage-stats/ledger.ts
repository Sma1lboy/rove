import { createHash } from "node:crypto"
import { constants, type Stats } from "node:fs"
import { mkdir, open, readFile, readdir, realpath, rename, stat, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { MAX_JSONL_LINE_CHARS } from "../engine/history/file-bounds.ts"
import { localDay } from "../lib/pure/local-day.ts"
import { entryCost } from "./prices.ts"
import type { EngineUsageLog, JsonlUsageLog, ParseState, UsageEntry } from "./types.ts"

export const WINDOW_DAYS = 42
const CACHE_VERSION = 2
const CHUNK = 1024 * 1024
const TAIL = 4096
const HEAD = 4096
const MAX_DEPTH = 6
const SLICE_MS = 12
const STAT_CONCURRENCY = 8

type Cells = [number, number, number, number, number, number, number]

interface FileCache {
  size: number
  mtimeMs: number
  ino: number
  offset: number
  head: string
  tail: string
  state: ParseState
  pending?: UsageEntry
  buckets: Record<string, Cells>
  keys: string[]
  dupesOf: string[]
}

interface LedgerFile {
  version: number
  tz: string
  files: Record<string, Record<string, FileCache>>
}

export interface UsageRow {
  readonly day: string
  readonly engine: string
  readonly model: string
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheWrite: number
  readonly entries: number
  readonly cost: number
  readonly unpricedTokens: number
}

export interface UsageFileRow extends UsageRow {
  readonly path: string
}

export interface UsageLedgerSnapshot {
  readonly since: string
  readonly through: string
  readonly scannedAt: number
  readonly files: number
  readonly rows: readonly UsageRow[]
}

export { localDay }

export function windowStart(now: number, days = WINDOW_DAYS): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - (days - 1))
  return d.getTime()
}

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone ?? ""
const shortKey = (key: string) => createHash("sha256").update(key).digest("base64url").slice(0, 16)
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("base64url")
const tokensOf = (e: UsageEntry) => e.input + e.output + e.cacheRead + e.cacheWrite
const bucketKey = (e: UsageEntry) => `${localDay(e.at)}\t${e.model}`

function addTo(buckets: Record<string, Cells>, e: UsageEntry): void {
  const total = tokensOf(e)
  if (total <= 0) return
  const key = bucketKey(e)
  let cells = buckets[key]
  if (!cells) {
    cells = [0, 0, 0, 0, 0, 0, 0]
    buckets[key] = cells
  }
  cells[0] += e.input
  cells[1] += e.output
  cells[2] += e.cacheRead
  cells[3] += e.cacheWrite
  cells[4] += 1
  const cost = entryCost(e)
  if (cost === null) cells[6] += total
  else cells[5] += cost
}

function merged(a: UsageEntry, b: UsageEntry): UsageEntry {
  return {
    ...a,
    input: Math.max(a.input, b.input),
    output: Math.max(a.output, b.output),
    cacheRead: Math.max(a.cacheRead, b.cacheRead),
    cacheWrite: Math.max(a.cacheWrite, b.cacheWrite),
    cacheWrite1h: Math.max(a.cacheWrite1h ?? 0, b.cacheWrite1h ?? 0),
    ...(a.cost !== undefined || b.cost !== undefined ? { cost: Math.max(a.cost ?? 0, b.cost ?? 0) } : {}),
  }
}

function freshFile(st: Stats): FileCache {
  return {
    size: 0,
    mtimeMs: st.mtimeMs,
    ino: st.ino,
    offset: 0,
    head: "",
    tail: "",
    state: {},
    buckets: {},
    keys: [],
    dupesOf: [],
  }
}

interface CellRow {
  readonly engine: string
  readonly path: string
  readonly key: string
  readonly c: Cells
}

interface Owners {
  readonly owner: Map<string, string>
}

function release(owners: Owners, path: string, file: FileCache | undefined): void {
  for (const key of file?.keys ?? []) if (owners.owner.get(key) === path) owners.owner.delete(key)
  if (file?.pending?.key && owners.owner.get(file.pending.key) === path) owners.owner.delete(file.pending.key)
}

export interface LedgerOptions {
  readonly cachePath: string
  readonly logs: ReadonlyMap<string, EngineUsageLog>
  readonly now?: () => number
  readonly days?: number
  readonly onProgress?: (done: number, total: number) => void
}

async function walk(
  root: string,
  since: number,
  depth: number,
  out: { path: string; st: Stats }[],
  tick: () => Promise<void>,
) {
  let entries: import("node:fs").Dirent[]
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return
  }
  await tick()
  const dirs: string[] = []
  const files: string[] = []
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      if (depth < MAX_DEPTH) dirs.push(path)
    } else if (entry.isFile() && entry.name.endsWith(".jsonl")) files.push(path)
  }
  for (let i = 0; i < files.length; i += STAT_CONCURRENCY) {
    const slice = files.slice(i, i + STAT_CONCURRENCY)
    const stats = await Promise.all(slice.map((p) => stat(p).catch(() => null)))
    for (let j = 0; j < slice.length; j++) {
      const st = stats[j]
      if (st && st.mtimeMs >= since) out.push({ path: slice[j] as string, st })
    }
  }
  for (const dir of dirs) await walk(dir, since, depth + 1, out, tick)
}

function yielder(): () => Promise<void> {
  let slice = Date.now()
  return async () => {
    if (Date.now() - slice < SLICE_MS) return
    await new Promise<void>((r) => setImmediate(r))
    slice = Date.now()
  }
}

async function readSlice(path: string, from: number, length: number): Promise<Buffer> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const buf = Buffer.alloc(length)
    return buf.subarray(0, (await handle.read(buf, 0, length, from)).bytesRead)
  } finally {
    await handle.close()
  }
}

export class UsageLedger {
  private data: LedgerFile | null = null
  private loadedFresh = false
  private activeScan: Promise<UsageLedgerSnapshot> | null = null
  private lastSnapshot: UsageLedgerSnapshot | null = null
  private readonly owners: Owners = { owner: new Map() }
  private queried: readonly CellRow[] = []

  constructor(private readonly opts: LedgerOptions) {}

  private now(): number {
    return (this.opts.now ?? Date.now)()
  }

  private async load(): Promise<LedgerFile> {
    if (this.data) return this.data
    let parsed: LedgerFile | null = null
    try {
      parsed = JSON.parse(await readFile(this.opts.cachePath, "utf8")) as LedgerFile
    } catch {}
    const fresh: LedgerFile = { version: CACHE_VERSION, tz: timeZone(), files: {} }
    const valid = Boolean(parsed && parsed.version === CACHE_VERSION && parsed.tz === timeZone() && parsed.files)
    this.data = valid ? (parsed as LedgerFile) : fresh
    this.loadedFresh = !valid
    for (const files of Object.values(this.data.files))
      for (const [path, file] of Object.entries(files)) {
        for (const key of file.keys) if (!this.owners.owner.has(key)) this.owners.owner.set(key, path)
        if (file.pending?.key) this.owners.owner.set(file.pending.key, path)
      }
    return this.data
  }

  async peekCached(): Promise<UsageLedgerSnapshot | null> {
    const data = await this.load()
    if (this.loadedFresh) return null
    let files = 0
    for (const map of Object.values(data.files)) files += Object.keys(map).length
    if (files === 0) return null
    const now = this.now()
    return this.buildSnapshot(data, localDay(windowStart(now, this.opts.days)), localDay(now), files, 0)
  }

  scanSwr(freshMs: number): Promise<UsageLedgerSnapshot> {
    if (this.lastSnapshot) {
      if (this.now() - this.lastSnapshot.scannedAt >= freshMs && !this.activeScan) void this.scan().catch(() => {})
      return Promise.resolve(this.lastSnapshot)
    }
    return this.peekCached().then((cached) => {
      if (!cached) return this.scan()
      this.lastSnapshot = cached
      if (!this.activeScan) void this.scan().catch(() => {})
      return cached
    })
  }

  scan(): Promise<UsageLedgerSnapshot> {
    if (this.activeScan) return this.activeScan
    const work = this.runScan()
      .then((snapshot) => {
        this.lastSnapshot = snapshot
        return snapshot
      })
      .finally(() => {
        if (this.activeScan === work) this.activeScan = null
      })
    this.activeScan = work
    return work
  }

  private async runScan(): Promise<UsageLedgerSnapshot> {
    const data = await this.load()
    let dirty = this.loadedFresh
    this.loadedFresh = false
    const since = windowStart(this.now(), this.opts.days)
    const sinceDay = localDay(since)
    const throughDay = localDay(this.now())
    const tick = yielder()
    const work: { engine: string; log: JsonlUsageLog; path: string; st: Stats }[] = []
    for (const [engine, log] of this.opts.logs) {
      if (log.kind !== "jsonl") continue
      const found: { path: string; st: Stats }[] = []
      const roots = new Set<string>()
      for (const root of log.roots()) roots.add(await realpath(root).catch(() => root))
      for (const root of roots) await walk(root, since, 0, found, tick)
      let known = data.files[engine]
      if (!known) {
        known = {}
        data.files[engine] = known
      }
      const live = new Set(found.map((f) => f.path))
      for (const path of Object.keys(known))
        if (!live.has(path)) {
          this.drop(data, engine, path)
          dirty = true
        }
      found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
      for (const item of found) work.push({ engine, log, path: item.path, st: item.st })
    }
    for (const files of Object.values(data.files))
      for (const file of Object.values(files))
        for (const key of Object.keys(file.buckets))
          if (key.slice(0, 10) < sinceDay) {
            delete file.buckets[key]
            dirty = true
          }
    let done = 0
    let queue = work
    while (queue.length > 0) {
      this.dropped.clear()
      for (const item of queue) {
        const files = data.files[item.engine] ?? {}
        try {
          const res = await this.scanFile(data, item.engine, item.path, files[item.path], item.log, tick, item.st)
          files[item.path] = res.file
          if (res.changed) dirty = true
        } catch {
          this.drop(data, item.engine, item.path)
          dirty = true
        }
        this.opts.onProgress?.(++done, work.length)
      }
      const again = new Set(this.dropped)
      queue = work.filter((item) => again.has(item.path) && data.files[item.engine]?.[item.path] === undefined)
      done = work.length - queue.length
    }
    if (dirty) await this.save(data)
    const queried: CellRow[] = []
    for (const [engine, log] of this.opts.logs) {
      if (log.kind !== "query") continue
      const seen = new Set<string>()
      const buckets: Record<string, Cells> = {}
      try {
        for (const entry of await log.read(since)) {
          if (entry.key) {
            if (seen.has(entry.key)) continue
            seen.add(entry.key)
          }
          addTo(buckets, entry)
        }
      } catch {}
      for (const [key, c] of Object.entries(buckets)) queried.push({ engine, path: "", key, c })
      await tick()
    }
    this.queried = queried
    return this.buildSnapshot(data, sinceDay, throughDay, work.length, this.now())
  }

  private *cellRows(data: LedgerFile): Generator<CellRow> {
    for (const [engine, files] of Object.entries(data.files))
      for (const [path, file] of Object.entries(files)) {
        for (const [key, c] of Object.entries(file.buckets)) yield { engine, path, key, c }
        if (!file.pending) continue
        const one: Record<string, Cells> = {}
        addTo(one, file.pending)
        for (const [key, c] of Object.entries(one)) yield { engine, path, key, c }
      }
    yield* this.queried
  }

  fileRows(since: string): UsageFileRow[] {
    const rows: UsageFileRow[] = []
    if (!this.data) return rows
    for (const { engine, path, key, c } of this.cellRows(this.data)) {
      const [day = "", model = ""] = key.split("\t")
      if (day < since) continue
      const [input, output, cacheRead, cacheWrite, entries, cost, unpricedTokens] = c
      rows.push({ day, engine, model, path, input, output, cacheRead, cacheWrite, entries, cost, unpricedTokens })
    }
    return rows
  }

  private buildSnapshot(
    data: LedgerFile,
    sinceDay: string,
    throughDay: string,
    filesCount: number,
    scannedAt: number,
  ): UsageLedgerSnapshot {
    const rows = new Map<string, UsageRow>()
    for (const { engine, key, c } of this.cellRows(data)) {
      const [day = "", model = ""] = key.split("\t")
      if (day < sinceDay || day > throughDay) continue
      const id = `${engine}\t${key}`
      const p = rows.get(id)
      rows.set(id, {
        day,
        engine,
        model,
        input: (p?.input ?? 0) + c[0],
        output: (p?.output ?? 0) + c[1],
        cacheRead: (p?.cacheRead ?? 0) + c[2],
        cacheWrite: (p?.cacheWrite ?? 0) + c[3],
        entries: (p?.entries ?? 0) + c[4],
        cost: (p?.cost ?? 0) + c[5],
        unpricedTokens: (p?.unpricedTokens ?? 0) + c[6],
      })
    }
    return {
      since: sinceDay,
      through: throughDay,
      scannedAt,
      files: filesCount,
      rows: [...rows.values()].sort((a, b) => a.day.localeCompare(b.day) || a.engine.localeCompare(b.engine)),
    }
  }

  private readonly dropped = new Set<string>()

  private drop(data: LedgerFile, engine: string, path: string): void {
    const files = data.files[engine]
    const file = files?.[path]
    if (!files || !file) return
    release(this.owners, path, file)
    delete files[path]
    this.dropped.add(path)
    for (const [other, cache] of Object.entries(files)) if (cache.dupesOf.includes(path)) this.drop(data, engine, other)
  }

  private async scanFile(
    data: LedgerFile,
    engine: string,
    path: string,
    prev: FileCache | undefined,
    log: JsonlUsageLog,
    tick: () => Promise<void>,
    preStat?: Stats,
  ): Promise<{ readonly file: FileCache; readonly changed: boolean }> {
    const st = preStat ?? (await stat(path))
    let file = prev
    if (file && file.size === st.size && file.mtimeMs === st.mtimeMs && file.ino === st.ino)
      return { file, changed: false }
    if (
      file &&
      (file.ino !== st.ino || st.size <= file.size || st.size < file.offset || !(await this.edgesMatch(path, file)))
    ) {
      this.drop(data, engine, path)
      this.dropped.delete(path)
      file = undefined
    }
    file ??= freshFile(st)
    const seen = new Set(file.keys)
    let offset = file.offset
    let carry: Buffer | null = null
    let skipping = false
    while (offset + (carry?.length ?? 0) < st.size) {
      const start = offset + (carry?.length ?? 0)
      const chunk = await readSlice(path, start, Math.min(CHUNK, st.size - start))
      if (chunk.length === 0) break
      const buf: Buffer = carry ? Buffer.concat([carry, chunk]) : chunk
      let lineStart = 0
      for (let nl = buf.indexOf(10); nl !== -1; nl = buf.indexOf(10, lineStart)) {
        if (!skipping) this.step(path, file, seen, log, buf.toString("utf8", lineStart, nl))
        skipping = false
        lineStart = nl + 1
      }
      offset += lineStart
      carry = lineStart < buf.length ? buf.subarray(lineStart) : null
      if (carry && carry.length > MAX_JSONL_LINE_CHARS) {
        offset += carry.length
        carry = null
        skipping = true
      }
      await tick()
    }
    Object.assign(file, { offset, size: st.size, mtimeMs: st.mtimeMs, ino: st.ino }, await this.edges(path, offset))
    return { file, changed: true }
  }

  private async edges(path: string, offset: number): Promise<{ head: string; tail: string }> {
    if (offset === 0) return { head: "", tail: "" }
    const [head, tail] = await Promise.all([
      readSlice(path, 0, Math.min(HEAD, offset)),
      readSlice(path, Math.max(0, offset - TAIL), Math.min(TAIL, offset)),
    ])
    return { head: digest(head), tail: digest(tail) }
  }

  private async edgesMatch(path: string, file: FileCache): Promise<boolean> {
    const now = await this.edges(path, file.offset)
    return now.head === file.head && now.tail === file.tail
  }

  private step(path: string, file: FileCache, seen: Set<string>, log: JsonlUsageLog, line: string): void {
    if (!log.needles.some((needle) => line.includes(needle))) return
    let entry: UsageEntry | null
    try {
      entry = log.parse(line, file.state)
    } catch {
      return
    }
    if (!entry) return
    if (!entry.key) {
      addTo(file.buckets, entry)
      return
    }
    const k = shortKey(entry.key)
    if (file.pending?.key === k) {
      file.pending = merged(file.pending, entry)
      return
    }
    const owner = this.owners.owner.get(k)
    if (owner !== undefined && owner !== path) {
      if (!file.dupesOf.includes(owner)) file.dupesOf.push(owner)
      return
    }
    if (seen.has(k)) return
    if (file.pending) {
      addTo(file.buckets, file.pending)
      if (file.pending.key) file.keys.push(file.pending.key)
    }
    this.owners.owner.set(k, path)
    seen.add(k)
    file.pending = { ...entry, key: k }
  }

  private async save(data: LedgerFile): Promise<void> {
    try {
      await mkdir(dirname(this.opts.cachePath), { recursive: true })
      const tmp = `${this.opts.cachePath}.${process.pid}.tmp`
      await writeFile(tmp, JSON.stringify(data), { mode: 0o600 })
      await rename(tmp, this.opts.cachePath)
    } catch {}
  }
}
