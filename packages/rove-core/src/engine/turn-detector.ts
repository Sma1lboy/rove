import { constants } from "node:fs"
import { open, stat } from "node:fs/promises"
import { isObject } from "@sma1lboy/rove-core/lib/is-object.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import * as claudeHistory from "./claude-code-local/history"
import * as codexHistory from "./codex-local/history"
import { MAX_ENGINE_FILE_BYTES, isJsonlLineWithinBound } from "./file-bounds"
import { engineEntry } from "./registry.ts"

export type ChatTabTurnState =
  | "idle"
  | "running"
  | "done"
  | "error"
  | "rate_limited"
  | "dead"
  | "needs_input"
  | "unknown"

export interface TurnCompletionMarker {
  readonly id: string
  readonly timestampMs: number
  readonly source: VendorId
}

export interface TranscriptScan {
  readonly marker: TurnCompletionMarker | null
  readonly mtimeMs: number
}

export abstract class EngineTurnDetector {
  abstract readonly vendor: VendorId

  supportsCompletionMarkers(): boolean {
    return true
  }

  abstract latestActivity(worktree: string): Promise<TranscriptScan>

  async latestCompletion(worktree: string): Promise<TurnCompletionMarker | null> {
    return (await this.latestActivity(worktree)).marker
  }

  async latestActivityInFile(_transcriptPath: string): Promise<TranscriptScan | null> {
    return null
  }
}

export function createEngineTurnDetector(vendor: VendorId): EngineTurnDetector {
  return engineEntry(vendor).createTurnDetector()
}

interface TranscriptFileDeps {
  readFile?(path: string): Promise<string | null>
  statMtimeMs?(path: string): Promise<number>
  statFile?(path: string): Promise<{ mtimeMs: number; size: number; ctimeMs: number; ino: number; dev: number } | null>
}

export interface ClaudeTurnDetectorDeps extends TranscriptFileDeps {
  listSessionFiles(worktree: string): Promise<claudeHistory.WorktreeSessionFile[]>
}

export interface CodexTurnDetectorDeps extends TranscriptFileDeps {
  findLatestRollout(worktree: string): Promise<{ path: string; mtimeMs: number } | null>
}

const statFile: NonNullable<TranscriptFileDeps["statFile"]> = (path) => stat(path).catch(() => null)

interface FileState {
  readonly dev: number
  readonly ino: number
  readonly size: number
  readonly mtimeMs: number
  readonly ctimeMs: number
  readonly scan: MarkerScan
  readonly pending: Buffer
  readonly result: TranscriptScan
}

const SCAN_CHUNK_BYTES = 1024 * 1024

async function scanAppended(
  path: string,
  info: { size: number; dev: number; ino: number; mtimeMs: number; ctimeMs: number },
  prev: FileState | undefined,
  kind: CompletionKind,
): Promise<FileState | null> {
  if (info.size > MAX_ENGINE_FILE_BYTES) return null
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    if (!(await file.stat()).isFile()) return null
    const scan = prev ? { ...prev.scan } : newMarkerScan()
    let pending = prev?.pending ?? Buffer.alloc(0)
    let pos = prev?.size ?? 0
    while (pos < info.size) {
      const chunk = Buffer.allocUnsafe(Math.min(SCAN_CHUNK_BYTES, info.size - pos))
      const { bytesRead } = await file.read(chunk, 0, chunk.length, pos)
      if (bytesRead === 0) break
      pos += bytesRead
      let from = 0
      for (let nl = chunk.indexOf(10, 0); nl !== -1 && nl < bytesRead; nl = chunk.indexOf(10, from)) {
        const line = pending.length ? Buffer.concat([pending, chunk.subarray(from, nl)]) : chunk.subarray(from, nl)
        pending = Buffer.alloc(0)
        scanBufferLine(scan, kind, line)
        from = nl + 1
      }
      if (from < bytesRead) pending = Buffer.concat([pending, chunk.subarray(from, bytesRead)])
    }
    const result = { marker: markerOf(scan, kind, path, info.mtimeMs), mtimeMs: info.mtimeMs }
    return { ...info, size: pos, scan, pending, result }
  } finally {
    await file.close()
  }
}

function incrementalReader(deps: TranscriptFileDeps, kind: CompletionKind) {
  const cache = new Map<string, FileState>()
  const statOf = deps.statFile ?? statFile
  return async (path: string): Promise<TranscriptScan | null> => {
    const info = await statOf(path)
    if (!info) return null
    const hit = cache.get(path)
    const sameFile = hit !== undefined && hit.dev === info.dev && hit.ino === info.ino
    if (
      sameFile &&
      info.mtimeMs > 0 &&
      hit.size === info.size &&
      hit.mtimeMs === info.mtimeMs &&
      hit.ctimeMs === info.ctimeMs
    )
      return hit.result
    let next: FileState | null
    try {
      next = await scanAppended(path, info, sameFile && info.size > hit.size ? hit : undefined, kind)
    } catch {
      next = null
    }
    cache.delete(path)
    if (!next) return null
    cache.set(path, next)
    if (cache.size > 8) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    return next.result
  }
}

function completionReader(deps: TranscriptFileDeps, kind: CompletionKind) {
  const readFile = deps.readFile
  if (!readFile) {
    const read = incrementalReader(deps, kind)
    return (path: string, _knownMtime?: number) => read(path)
  }
  const cache = new Map<string, { key: string; scan: TranscriptScan }>()
  return async (path: string, knownMtime?: number): Promise<TranscriptScan | null> => {
    const info = deps.statFile ? await deps.statFile(path) : null
    if (deps.statFile && !info) return null
    const mtimeMs =
      info?.mtimeMs ??
      knownMtime ??
      (await (deps.statMtimeMs ?? (async (p) => (await statFile(p))?.mtimeMs ?? 0))(path))
    if (!info && knownMtime === undefined && mtimeMs === 0) return null
    const key = info ? `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}` : String(mtimeMs)
    const hit = cache.get(path)
    if (mtimeMs > 0 && hit?.key === key) return hit.scan
    let raw: string | null
    try {
      raw = await readFile(path)
    } catch {
      cache.delete(path)
      return null
    }
    if (raw === null) {
      cache.delete(path)
      return null
    }
    const scan = { marker: latestMarkerFromJsonl(kind, raw, path, mtimeMs), mtimeMs }
    cache.delete(path)
    cache.set(path, { key, scan })
    if (cache.size > 8) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    return scan
  }
}

const defaultClaudeDeps: ClaudeTurnDetectorDeps = {
  listSessionFiles: (worktree) => claudeHistory.listSessionFilesForWorktree(worktree),
  statFile,
}

export class ClaudeTurnDetector extends EngineTurnDetector {
  readonly vendor = "claude" as const
  private readonly readCompletion

  constructor(private readonly deps: ClaudeTurnDetectorDeps = defaultClaudeDeps) {
    super()
    this.readCompletion = completionReader(deps, CLAUDE_COMPLETION)
  }

  async latestActivity(worktree: string): Promise<TranscriptScan> {
    const files = await this.deps.listSessionFiles(worktree)
    const mtimeMs = files[0]?.mtimeMs ?? 0
    let latest: TurnCompletionMarker | null = null
    for (const file of files.slice(0, 4)) {
      const marker = (await this.readCompletion(file.path, file.mtimeMs))?.marker
      if (marker && (!latest || marker.timestampMs > latest.timestampMs)) latest = marker
    }
    return { marker: latest, mtimeMs }
  }

  override latestActivityInFile(transcriptPath: string): Promise<TranscriptScan | null> {
    return this.readCompletion(transcriptPath)
  }
}

const defaultCodexDeps: CodexTurnDetectorDeps = {
  findLatestRollout: (worktree) => codexHistory.findLatestRolloutForWorktree(worktree),
  statFile,
}

export class CodexTurnDetector extends EngineTurnDetector {
  readonly vendor = "codex" as const
  private readonly readCompletion

  constructor(private readonly deps: CodexTurnDetectorDeps = defaultCodexDeps) {
    super()
    this.readCompletion = completionReader(deps, CODEX_COMPLETION)
  }

  override latestActivityInFile(transcriptPath: string): Promise<TranscriptScan | null> {
    return this.readCompletion(transcriptPath)
  }

  async latestActivity(worktree: string): Promise<TranscriptScan> {
    if (!worktree) return { marker: null, mtimeMs: 0 }
    const found = await this.deps.findLatestRollout(worktree)
    return found
      ? ((await this.readCompletion(found.path, found.mtimeMs)) ?? { marker: null, mtimeMs: 0 })
      : { marker: null, mtimeMs: 0 }
  }
}

export class UnknownTurnDetector extends EngineTurnDetector {
  constructor(readonly vendor: VendorId) {
    super()
  }

  override supportsCompletionMarkers(): boolean {
    return false
  }

  async latestActivity(): Promise<TranscriptScan> {
    return { marker: null, mtimeMs: 0 }
  }
}

const CLAUDE_TURN_END_STOP_REASONS = new Set(["end_turn", "stop_sequence", "max_tokens", "refusal"])
const CODEX_ROLLOUT_DONE_EVENTS = new Set(["task_complete", "turn_complete", "turn_aborted"])

interface CompletionKind {
  readonly source: "claude" | "codex"
  readonly needles: readonly string[]
  readonly isCompletion: (record: Record<string, unknown>) => boolean
}

const CLAUDE_COMPLETION: CompletionKind = {
  source: "claude",
  needles: ["stop_reason"],
  isCompletion: (record) => {
    const inner = isObject(record.message) ? record.message : record
    return (
      inner.role === "assistant" &&
      typeof inner.stop_reason === "string" &&
      CLAUDE_TURN_END_STOP_REASONS.has(inner.stop_reason)
    )
  },
}

const CODEX_COMPLETION: CompletionKind = {
  source: "codex",
  needles: ["turn.completed", ...CODEX_ROLLOUT_DONE_EVENTS],
  isCompletion: (record) => {
    if (record.type === "turn.completed") return true
    if (record.type !== "event_msg") return false
    const payload = isObject(record.payload) ? record.payload : undefined
    return typeof payload?.type === "string" && CODEX_ROLLOUT_DONE_EVENTS.has(payload.type)
  },
}

interface MarkerScan {
  lines: number
  timed: { ts: number; line: number } | null
  untimedLine: number
}

function newMarkerScan(): MarkerScan {
  return { lines: 0, timed: null, untimedLine: 0 }
}

function scanRecordLine(scan: MarkerScan, kind: CompletionKind, line: string): void {
  const record = parseJsonLine(line)
  if (!record || !kind.isCompletion(record)) return
  const ts = typeof record.timestamp === "string" ? Date.parse(record.timestamp) : Number.NaN
  if (!Number.isFinite(ts)) scan.untimedLine = scan.lines
  else if (!scan.timed || ts >= scan.timed.ts) scan.timed = { ts, line: scan.lines }
}

function scanStringLine(scan: MarkerScan, kind: CompletionKind, line: string): void {
  scan.lines++
  if (kind.needles.some((n) => line.includes(n))) scanRecordLine(scan, kind, line)
}

function scanBufferLine(scan: MarkerScan, kind: CompletionKind, line: Buffer): void {
  scan.lines++
  if (kind.needles.some((n) => line.includes(n))) scanRecordLine(scan, kind, line.toString("utf8"))
}

function markerOf(
  scan: MarkerScan,
  kind: CompletionKind,
  sourceId: string,
  fallbackTs: number,
): TurnCompletionMarker | null {
  let best = scan.timed
  if (
    scan.untimedLine > 0 &&
    (!best || fallbackTs > best.ts || (fallbackTs === best.ts && scan.untimedLine > best.line))
  )
    best = { ts: fallbackTs, line: scan.untimedLine }
  return best
    ? { id: `${kind.source}:${sourceId}:${best.ts}:${best.line}`, timestampMs: best.ts, source: kind.source }
    : null
}

function latestMarkerFromJsonl(kind: CompletionKind, raw: string, sourceId: string, fallbackTs: number) {
  const scan = newMarkerScan()
  for (const line of raw.split("\n")) scanStringLine(scan, kind, line)
  return markerOf(scan, kind, sourceId, fallbackTs)
}

export function latestClaudeCompletionMarkerFromJsonl(
  raw: string,
  sourceId = "claude",
  fallbackMtimeMs = 0,
): TurnCompletionMarker | null {
  return latestMarkerFromJsonl(CLAUDE_COMPLETION, raw, sourceId, fallbackMtimeMs)
}

export function latestCodexCompletionMarkerFromJsonl(raw: string, sourceId = "codex"): TurnCompletionMarker | null {
  return latestMarkerFromJsonl(CODEX_COMPLETION, raw, sourceId, 0)
}

function parseJsonLine(line: string): Record<string, unknown> | null {
  if (!isJsonlLineWithinBound(line)) return null
  const trimmed = line.trim()
  if (!trimmed) return null
  try {
    const parsed = JSON.parse(trimmed) as unknown
    return isObject(parsed) ? parsed : null
  } catch {
    return null
  }
}
