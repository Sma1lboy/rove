import { readdir, stat } from "node:fs/promises"
import path from "node:path"
import { vendorConfigHome } from "../../core/vendor-home"
import { isJsonlLineWithinBound, readFirstLineBounded, readTextFileBounded } from "../../history/file-bounds"
import { sameHistoryWorktree } from "../../history/history-worktree"

export interface HistoryDeps {
  sessionsDir(): string
  readdir(p: string): Promise<string[]>
  readFile(p: string): Promise<string>
  readHead?(p: string): Promise<string>
  stat(p: string): Promise<FileStamp>
}

interface FileStamp {
  mtimeMs: number
  size?: number
  ctimeMs?: number
  ino?: number
  dev?: number
  isFile?(): boolean
}

export const defaultHistoryDeps: HistoryDeps = {
  sessionsDir: () => path.join(vendorConfigHome("codex"), "sessions"),
  readdir: (p) => readdir(p),
  readFile: readTextFileBounded,
  readHead: readFirstLineBounded,
  stat,
}

const UUID_AT_END = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i
const FULL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const IO_CONCURRENCY = 8
// A change within one tick of the file system clock leaves the stamp as it was; the coarsest (FAT) is 2 s.
const STAMP_TICK_MS = 2000

function sameStamp(a: FileStamp, b: FileStamp): boolean {
  return a.mtimeMs === b.mtimeMs && a.size === b.size && a.ctimeMs === b.ctimeMs && a.ino === b.ino && a.dev === b.dev
}

function rolloutMeta(raw: string) {
  for (const line of raw.split("\n")) {
    if (!isJsonlLineWithinBound(line)) return null
    if (!line.trim()) continue
    try {
      const record: unknown = JSON.parse(line)
      if (typeof record !== "object" || record === null || !("type" in record) || record.type !== "session_meta")
        return null
      if (!("payload" in record) || typeof record.payload !== "object" || record.payload === null) return null
      const cwd = "cwd" in record.payload && typeof record.payload.cwd === "string" ? record.payload.cwd : ""
      const timestamp =
        "timestamp" in record ? record.timestamp : "timestamp" in record.payload ? record.payload.timestamp : undefined
      return { cwd, startedMs: typeof timestamp === "string" ? Date.parse(timestamp) : Number.NaN }
    } catch {
      return null
    }
  }
  return null
}

export function rolloutCwd(raw: string): string {
  return rolloutMeta(raw)?.cwd ?? ""
}

interface SessionFile {
  startedMs: number
  path: string
  sessionId: string
  cwd: string
  stamp: FileStamp
}

class RolloutCatalog {
  private directories = new Map<string, { stamp: FileStamp; names: string[]; settled: boolean }>()
  private metadata = new Map<string, SessionFile>()
  private located = new Map<string, string>()
  private refreshing: Promise<SessionFile[]> | undefined

  constructor(
    readonly root: string,
    private readonly deps: HistoryDeps,
  ) {}

  private async names(dir: string): Promise<string[]> {
    const stamp = await this.deps.stat(dir).catch(() => null)
    const hit = this.directories.get(dir)
    if (!stamp) {
      this.directories.delete(dir)
      return []
    }
    if (hit?.settled && sameStamp(hit.stamp, stamp)) return hit.names
    const settled = stamp.ctimeMs !== undefined && Date.now() - stamp.ctimeMs > STAMP_TICK_MS
    let names: string[]
    try {
      names = (await this.deps.readdir(dir)).sort().reverse()
    } catch {
      return hit?.names ?? []
    }
    this.directories.set(dir, { stamp, names, settled })
    return names
  }

  async *files(): AsyncGenerator<string> {
    const visited = new Set<string>([this.root])
    for (const year of await this.names(this.root)) {
      if (!/^\d{4}$/.test(year)) continue
      const yp = path.join(this.root, year)
      visited.add(yp)
      for (const month of await this.names(yp)) {
        if (!/^(0[1-9]|1[0-2])$/.test(month)) continue
        const mp = path.join(yp, month)
        visited.add(mp)
        for (const day of await this.names(mp)) {
          if (!/^(0[1-9]|[12]\d|3[01])$/.test(day)) continue
          const dp = path.join(mp, day)
          visited.add(dp)
          for (const name of await this.names(dp)) {
            if (name.startsWith("rollout-") && name.endsWith(".jsonl")) yield path.join(dp, name)
          }
        }
      }
    }
    for (const dir of this.directories.keys()) if (!visited.has(dir)) this.directories.delete(dir)
  }

  async locate(sessionId: string): Promise<string | undefined> {
    if (!FULL_UUID.test(sessionId)) return undefined
    const id = sessionId.toLowerCase()
    const hit = this.located.get(id)
    if (hit && (await this.isFile(hit))) return hit
    this.located.delete(id)
    for await (const file of this.files()) {
      if (path.basename(file).match(UUID_AT_END)?.[1]?.toLowerCase() !== id || !(await this.isFile(file))) continue
      if (this.located.size >= 256) {
        const oldest = this.located.keys().next().value
        if (oldest !== undefined) this.located.delete(oldest)
      }
      this.located.set(id, file)
      return file
    }
    return undefined
  }

  private async isFile(file: string): Promise<boolean> {
    const info = await this.deps.stat(file).catch(() => null)
    return info !== null && (info.isFile?.() ?? true)
  }

  sessions(): Promise<SessionFile[]> {
    if (!this.refreshing)
      this.refreshing = this.refresh().finally(() => {
        this.refreshing = undefined
      })
    return this.refreshing
  }

  private async refresh(): Promise<SessionFile[]> {
    const next = new Map<string, SessionFile>()
    const files: string[] = []
    for await (const file of this.files()) files.push(file)
    let cursor = 0
    const readNext = async () => {
      while (cursor < files.length) {
        const file = files[cursor++]
        if (file === undefined) break
        const stamp = await this.deps.stat(file).catch(() => null)
        if (!stamp) continue
        const hit = this.metadata.get(file)
        if (hit && sameStamp(hit.stamp, stamp)) {
          next.set(file, hit)
          continue
        }
        const raw = await (this.deps.readHead ?? this.deps.readFile)(file).catch(() => "")
        const meta = rolloutMeta(raw)
        const sessionId = path.basename(file).match(UUID_AT_END)?.[1]
        if (meta?.cwd && sessionId) next.set(file, { path: file, sessionId, ...meta, stamp })
      }
    }
    await Promise.all(Array.from({ length: Math.min(IO_CONCURRENCY, files.length) }, readNext))
    this.metadata = next
    return files.flatMap((file) => {
      const entry = next.get(file)
      return entry ? [entry] : []
    })
  }
}

const catalogs = new WeakMap<HistoryDeps, RolloutCatalog>()
function catalog(deps: HistoryDeps): RolloutCatalog {
  const root = deps.sessionsDir()
  let current = catalogs.get(deps)
  if (!current || current.root !== root) {
    current = new RolloutCatalog(root, deps)
    catalogs.set(deps, current)
  }
  return current
}

export async function listRolloutFiles(deps: HistoryDeps = defaultHistoryDeps): Promise<string[]> {
  const files: string[] = []
  for await (const file of catalog(deps).files()) files.push(file)
  return files
}

export function findRolloutFile(
  sessionId: string,
  deps: HistoryDeps = defaultHistoryDeps,
): Promise<string | undefined> {
  return catalog(deps).locate(sessionId)
}

export async function worktreeRollouts(worktree: string, deps: HistoryDeps = defaultHistoryDeps) {
  if (!worktree) return []
  return (await catalog(deps).sessions()).filter((file) => sameHistoryWorktree(file.cwd, worktree))
}

export async function listSessionIdsForWorktree(
  worktree: string,
  deps: HistoryDeps = defaultHistoryDeps,
): Promise<string[]> {
  return (await worktreeRollouts(worktree, deps)).map((file) => file.sessionId).reverse()
}

export async function findLatestRolloutForWorktree(
  worktree: string,
  deps: HistoryDeps = defaultHistoryDeps,
): Promise<{ path: string; mtimeMs: number } | null> {
  if (!worktree) return null
  let best: { path: string; mtimeMs: number } | null = null
  for (const file of await catalog(deps).sessions()) {
    if (sameHistoryWorktree(file.cwd, worktree) && (!best || file.stamp.mtimeMs > best.mtimeMs))
      best = { path: file.path, mtimeMs: file.stamp.mtimeMs }
  }
  return best
}
