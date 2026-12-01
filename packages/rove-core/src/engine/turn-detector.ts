import { stat } from "node:fs/promises"
import { isObject } from "@sma1lboy/rove-core/lib/is-object.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import * as claudeHistory from "./claude-code-local/history"
import * as codexHistory from "./codex-local/history"
import { isJsonlLineWithinBound, readTextFileIfRegular } from "./file-bounds"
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
  readFile(path: string): Promise<string | null>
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

function completionReader(
  deps: TranscriptFileDeps,
  parse: (raw: string, path: string, mtimeMs: number) => TurnCompletionMarker | null,
) {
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
      raw = await deps.readFile(path)
    } catch {
      cache.delete(path)
      return null
    }
    if (raw === null) {
      cache.delete(path)
      return null
    }
    const scan = { marker: parse(raw, path, mtimeMs), mtimeMs }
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
  readFile: readTextFileIfRegular,
  statFile,
}

export class ClaudeTurnDetector extends EngineTurnDetector {
  readonly vendor = "claude" as const
  private readonly readCompletion

  constructor(private readonly deps: ClaudeTurnDetectorDeps = defaultClaudeDeps) {
    super()
    this.readCompletion = completionReader(deps, latestClaudeCompletionMarkerFromJsonl)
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
  readFile: readTextFileIfRegular,
  statFile,
}

export class CodexTurnDetector extends EngineTurnDetector {
  readonly vendor = "codex" as const
  private readonly readCompletion

  constructor(private readonly deps: CodexTurnDetectorDeps = defaultCodexDeps) {
    super()
    this.readCompletion = completionReader(deps, latestCodexCompletionMarkerFromJsonl)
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

export function latestClaudeCompletionMarkerFromJsonl(
  raw: string,
  sourceId = "claude",
  fallbackMtimeMs = 0,
): TurnCompletionMarker | null {
  let latest: TurnCompletionMarker | null = null
  let lineNo = 0
  for (const line of raw.split("\n")) {
    lineNo++
    const record = parseJsonLine(line)
    if (!record) continue
    const inner = isObject(record.message) ? record.message : record
    if (inner.role !== "assistant") continue
    if (typeof inner.stop_reason !== "string") continue
    if (!CLAUDE_TURN_END_STOP_REASONS.has(inner.stop_reason)) continue
    const timestampMs = timestampFromRecord(record, fallbackMtimeMs)
    const marker = {
      id: `claude:${sourceId}:${timestampMs}:${lineNo}`,
      timestampMs,
      source: "claude" as const,
    }
    if (!latest || marker.timestampMs >= latest.timestampMs) latest = marker
  }
  return latest
}

const CODEX_ROLLOUT_DONE_EVENTS = new Set(["task_complete", "turn_complete", "turn_aborted"])

function isCodexCompletionRecord(record: Record<string, unknown>): boolean {
  if (record.type === "turn.completed") return true
  if (record.type !== "event_msg") return false
  const payload = isObject(record.payload) ? record.payload : undefined
  return typeof payload?.type === "string" && CODEX_ROLLOUT_DONE_EVENTS.has(payload.type)
}

export function latestCodexCompletionMarkerFromJsonl(raw: string, sourceId = "codex"): TurnCompletionMarker | null {
  let latest: TurnCompletionMarker | null = null
  let lineNo = 0
  for (const line of raw.split("\n")) {
    lineNo++
    const record = parseJsonLine(line)
    if (!record || !isCodexCompletionRecord(record)) continue
    const timestampMs = timestampFromRecord(record, 0)
    const marker = {
      id: `codex:${sourceId}:${timestampMs}:${lineNo}`,
      timestampMs,
      source: "codex" as const,
    }
    if (!latest || marker.timestampMs >= latest.timestampMs) latest = marker
  }
  return latest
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

function timestampFromRecord(record: Record<string, unknown>, fallback: number): number {
  const ts = typeof record.timestamp === "string" ? Date.parse(record.timestamp) : Number.NaN
  return Number.isFinite(ts) ? ts : fallback
}
