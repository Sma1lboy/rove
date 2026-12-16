import { createHash } from "node:crypto"
import { constants, type Stats } from "node:fs"
import { mkdir, open, readFile, readdir, realpath, rename, stat, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { MAX_JSONL_LINE_CHARS } from "../engine/file-bounds.ts"
import { entryCost } from "./prices.ts"
import type { EngineUsageLog, JsonlUsageLog, ParseState, UsageEntry } from "./types.ts"

export const WINDOW_DAYS = 42
const CACHE_VERSION = 2
const CHUNK = 1024 * 1024
const TAIL = 4096
const HEAD = 4096
const MAX_DEPTH = 6
const SLICE_MS = 12

type Cells = [
  input: number,
  output: number,
  cacheRead: number,
  cacheWrite: number,
  entries: number,
  cost: number,
  unpriced: number,
]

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

export interface UsageLedgerSnapshot {
  readonly since: string
  readonly through: string
  readonly scannedAt: number
  readonly files: number
  readonly rows: readonly UsageRow[]
}

export function localDay(at: number): string {
  const d = new Date(at)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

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
  if (tokensOf(e) <= 0) return
  const key = bucketKey(e)
  const cells = buckets[key] ?? [0, 0, 0, 0, 0, 0, 0]
  buckets[key] = cells
  cells[0] += e.input
  cells[1] += e.output
  cells[2] += e.cacheRead
  cells[3] += e.cacheWrite
  cells[4] += 1
  const cost = entryCost(e)
  if (cost === null) cells[6] += tokensOf(e)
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

interface Owners {
  readonly owner: Map<string, string>
}

function release(owners: Owners, path: string, file: FileCache | undefined): void {
  for (const key of file?.keys ?? []) if (owners.owner.get(key) === path) owners.owner.delete(key)
  const pending = file?.pending?.key
  if (pending && owners.owner.get(pending) === path) owners.owner.delete(pending)
}

export interface LedgerOptions {
  readonly cachePath: string
  readonly logs: ReadonlyMap<string, EngineUsageLog>
  readonly now?: () => number
  readonly days?: number
  readonly onProgress?: (done: number, total: number) => void
}

async function walk(root: string, since: number, depth: number, out: string[], tick: () => Promise<void>) {
  let entries: import("node:fs").Dirent[]
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return
  }
  await tick()
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      if (depth < MAX_DEPTH) await walk(path, since, depth + 1, out, tick)
    } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
      try {
        if ((await stat(path)).mtimeMs >= since) out.push(path)
      } catch {}
    }
  }
}

function yielder(): () => Promise<void> {
  let slice = Date.now()
  return async () => {
    if (Date.now() - slice < SLICE_MS) return
    await new Promise<void>((resolve) => setImmediate(resolve))
    slice = Date.now()
  }
}

async function readSlice(path: string, from: number, length: number): Promise<Buffer> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const buf = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buf, 0, length, from)
    return buf.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

export class UsageLedger {
  private data: LedgerFile | null = null
  private readonly owners: Owners = { owner: new Map() }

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
    this.data = parsed && parsed.version === CACHE_VERSION && parsed.tz === timeZone() && parsed.files ? parsed : fresh
    for (const files of Object.values(this.data.files))
      for (const [path, file] of Object.entries(files)) {
        for (const key of file.keys) if (!this.owners.owner.has(key)) this.owners.owner.set(key, path)
        if (file.pending?.key) this.owners.owner.set(file.pending.key, path)
      }
    return this.data
  }

  async scan(): Promise<UsageLedgerSnapshot> {
    const data = await this.load()
    const since = windowStart(this.now(), this.opts.days)
    const sinceDay = localDay(since)
    const throughDay = localDay(this.now())
    const tick = yielder()
    const work: { engine: string; log: JsonlUsageLog; path: string }[] = []
    for (const [engine, log] of this.opts.logs) {
      if (log.kind !== "jsonl") continue
      const paths: string[] = []
      const roots = new Set<string>()
      for (const root of log.roots()) roots.add(await realpath(root).catch(() => root))
      for (const root of roots) await walk(root, since, 0, paths, tick)
      const known = data.files[engine] ?? {}
      data.files[engine] = known
      const live = new Set(paths)
      for (const path of Object.keys(known)) if (!live.has(path)) this.drop(data, engine, path)
      for (const path of paths.sort()) work.push({ engine, log, path })
    }
    for (const files of Object.values(data.files))
      for (const file of Object.values(files))
        for (const key of Object.keys(file.buckets)) if (key.slice(0, 10) < sinceDay) delete file.buckets[key]
    let done = 0
    let queue = work
    while (queue.length > 0) {
      this.dropped.clear()
      for (const item of queue) {
        const files = data.files[item.engine] ?? {}
        try {
          files[item.path] = await this.scanFile(data, item.engine, item.path, files[item.path], item.log, tick)
        } catch {
          this.drop(data, item.engine, item.path)
        }
        this.opts.onProgress?.(++done, work.length)
      }
      const again = new Set(this.dropped)
      queue = work.filter((item) => again.has(item.path) && data.files[item.engine]?.[item.path] === undefined)
      done = work.length - queue.length
    }
    await this.save(data)
    const rows = new Map<string, UsageRow>()
    const add = (engine: string, key: string, c: Cells) => {
      const [day = "", model = ""] = key.split("\t")
      if (day < sinceDay || day > throughDay) return
      const id = `${engine}\t${key}`
      const prev = rows.get(id)
      rows.set(id, {
        day,
        engine,
        model,
        input: (prev?.input ?? 0) + c[0],
        output: (prev?.output ?? 0) + c[1],
        cacheRead: (prev?.cacheRead ?? 0) + c[2],
        cacheWrite: (prev?.cacheWrite ?? 0) + c[3],
        entries: (prev?.entries ?? 0) + c[4],
        cost: (prev?.cost ?? 0) + c[5],
        unpricedTokens: (prev?.unpricedTokens ?? 0) + c[6],
      })
    }
    for (const [engine, files] of Object.entries(data.files))
      for (const file of Object.values(files)) {
        for (const [key, c] of Object.entries(file.buckets)) add(engine, key, c)
        if (file.pending) {
          const one: Record<string, Cells> = {}
          addTo(one, file.pending)
          for (const [key, c] of Object.entries(one)) add(engine, key, c)
        }
      }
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
      for (const [key, c] of Object.entries(buckets)) add(engine, key, c)
      await tick()
    }
    return {
      since: sinceDay,
      through: localDay(this.now()),
      scannedAt: this.now(),
      files: work.length,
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
  ): Promise<FileCache> {
    const st = await stat(path)
    let file = prev
    if (file && file.size === st.size && file.mtimeMs === st.mtimeMs && file.ino === st.ino) return file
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
    file.offset = offset
    file.size = st.size
    file.mtimeMs = st.mtimeMs
    file.ino = st.ino
    const edges = await this.edges(path, offset)
    file.head = edges.head
    file.tail = edges.tail
    return file
  }

  private async edges(path: string, offset: number): Promise<{ head: string; tail: string }> {
    if (offset === 0) return { head: "", tail: "" }
    const head = await readSlice(path, 0, Math.min(HEAD, offset))
    const tail = await readSlice(path, Math.max(0, offset - TAIL), Math.min(TAIL, offset))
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
