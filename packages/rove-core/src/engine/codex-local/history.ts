import { unlink } from "node:fs/promises"
import { isObject } from "@sma1lboy/rove-core/lib/is-object.ts"
import type { EngineHistory, EngineUsageSnapshot, Message } from "@sma1lboy/rove-core/types/engine.ts"
import { isJsonlLineWithinBound } from "../file-bounds"
import { type HistoryRange, foldLargeFile, fullHistory, largeHistory } from "../large-history.ts"
import { START_WINDOW_MS, matchFirstInput, transcriptPrefix } from "../task-transcript.ts"
import { deriveCodexUsageMetrics, parseJsonl, parseRolloutRaw } from "./history-parse"
import {
  type HistoryDeps,
  defaultHistoryDeps,
  findLatestRolloutForWorktree,
  findRolloutFile,
  listSessionIdsForWorktree,
  worktreeRollouts,
} from "./session-files"

export { deriveCodexUsageMetrics, parseJsonl } from "./history-parse"
export {
  type HistoryDeps,
  defaultHistoryDeps,
  findLatestRolloutForWorktree,
  findRolloutFile,
  listRolloutFiles,
  listSessionIdsForWorktree,
  rolloutCwd,
} from "./session-files"
import type { EngineHistoryReader } from "../registry.ts"

export async function latestTranscriptMtimeForWorktree(
  worktree: string,
  deps: HistoryDeps = defaultHistoryDeps,
): Promise<number> {
  return (await findLatestRolloutForWorktree(worktree, deps))?.mtimeMs ?? 0
}

export async function readHistory(
  sessionId: string,
  deps: HistoryDeps = defaultHistoryDeps,
): Promise<readonly Message[]> {
  return (await historyWindow(sessionId, deps)).messages
}

async function historyWindow(sessionId: string, deps: HistoryDeps, range?: HistoryRange) {
  const found = await findRolloutRaw(sessionId, deps)
  if (!found) return fullHistory([])
  if (!found.raw && deps === defaultHistoryDeps) {
    const window = await largeHistory(found.file, sessionId, parseJsonl, range)
    if (window) return window
  }
  return fullHistory(parseRolloutRaw(found.file, found.raw, sessionId).messages)
}

async function findRolloutRaw(sessionId: string, deps: HistoryDeps) {
  const file = await findRolloutFile(sessionId, deps)
  if (!file) return
  try {
    return { file, raw: await deps.readFile(file) }
  } catch {
    return
  }
}

export async function readHistoryWithMetrics(
  sessionId: string,
  deps: HistoryDeps = defaultHistoryDeps,
): Promise<EngineHistory> {
  const found = await findRolloutRaw(sessionId, deps)
  return found ? parseRolloutRaw(found.file, found.raw, sessionId) : { messages: [] }
}

export async function deleteHistory(sessionId: string, deps: HistoryDeps = defaultHistoryDeps): Promise<void> {
  const file = await findRolloutFile(sessionId, deps)
  if (!file) return
  try {
    await unlink(file)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return
    throw err
  }
}

export function parseCodexSessionModel(raw: string): string | null {
  const lines = raw.split("\n")
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!line || !line.includes('"model"') || !isJsonlLineWithinBound(line)) continue
    let record: unknown
    try {
      record = JSON.parse(line)
    } catch {
      continue
    }
    if (!isObject(record) || record.type !== "turn_context" || !isObject(record.payload)) continue
    const model = record.payload.model
    if (typeof model === "string" && model.trim()) return model.trim()
  }
  return null
}

export async function readSessionModel(
  sessionId: string,
  deps: HistoryDeps = defaultHistoryDeps,
): Promise<string | null> {
  const file = await findRolloutFile(sessionId, deps)
  if (!file) return null
  const raw = await deps.readFile(file).catch(() => "")
  return raw ? parseCodexSessionModel(raw) : null
}

export const codexHistoryReader: EngineHistoryReader = {
  async matchSession(worktree, origin) {
    if (origin.staleSessionId && !origin.prompt) {
      const ids = await listSessionIdsForWorktree(worktree)
      return ids.length === 1 ? (ids[0] ?? null) : null
    }
    if (!origin.prompt?.trim() || !origin.createdAt) return null
    const files = await worktreeRollouts(worktree)
    const start = Date.parse(origin.createdAt ?? "")
    const paths = new Map(
      files
        .filter((f) => !Number.isFinite(f.startedMs) || Math.abs(f.startedMs - start) <= START_WINDOW_MS)
        .map((file) => [file.sessionId, file.path]),
    )
    return matchFirstInput(origin, [...paths.keys()], async (id) => {
      const path = paths.get(id)
      if (!path) return
      const input = parseJsonl(await transcriptPrefix(path), id).find((m) => m.role === "user")
      if (input)
        return {
          text: input.blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n"),
          timestamp: input.timestamp,
        }
    })
  },
  listSessionIdsForWorktree: (worktree) => listSessionIdsForWorktree(worktree),
  readHistory: (sessionId) => readHistory(sessionId),
  readHistoryWindow: (id, range) => historyWindow(id, defaultHistoryDeps, range),
  readUsageSnapshot: async (sessionId) => {
    const file = await findRolloutFile(sessionId)
    const large =
      file &&
      (await foldLargeFile<EngineUsageSnapshot | undefined>(
        file,
        () => undefined,
        (text, prev) => deriveCodexUsageMetrics(text) ?? prev,
      ))
    return large || (await readHistoryWithMetrics(sessionId)).usageMetrics
  },
  readSessionModel: (sessionId) => readSessionModel(sessionId),
  transcriptPath: async (sessionId) => (await findRolloutFile(sessionId)) ?? null,
  latestTranscriptMtimeForWorktree: (worktree) => latestTranscriptMtimeForWorktree(worktree),
}
