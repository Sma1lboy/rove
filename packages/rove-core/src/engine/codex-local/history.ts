import { unlink } from "node:fs/promises"
import { isObject } from "@sma1lboy/rove-core/lib/is-object.ts"
import type { EngineHistory, Message } from "@sma1lboy/rove-core/types/engine.ts"
import { isJsonlLineWithinBound } from "../file-bounds"
import { parseRolloutRaw } from "./history-parse"
import {
  type HistoryDeps,
  defaultHistoryDeps,
  findLatestRolloutForWorktree,
  findRolloutFile,
  listSessionIdsForWorktree,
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
  return (await readHistoryWithMetrics(sessionId, deps)).messages
}

export async function readHistoryWithMetrics(
  sessionId: string,
  deps: HistoryDeps = defaultHistoryDeps,
): Promise<EngineHistory> {
  const file = await findRolloutFile(sessionId, deps)
  if (!file) return { messages: [] }
  let raw: string
  try {
    raw = await deps.readFile(file)
  } catch {
    return { messages: [] }
  }
  return parseRolloutRaw(file, raw, sessionId)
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
  listSessionIdsForWorktree: (worktree) => listSessionIdsForWorktree(worktree),
  readHistory: (sessionId) => readHistory(sessionId),
  readUsageSnapshot: async (sessionId) => (await readHistoryWithMetrics(sessionId)).usageMetrics,
  readSessionModel: (sessionId) => readSessionModel(sessionId),
  transcriptPath: async (sessionId) => (await findRolloutFile(sessionId)) ?? null,
  latestTranscriptMtimeForWorktree: (worktree) => latestTranscriptMtimeForWorktree(worktree),
}
