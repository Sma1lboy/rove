import { unlink } from "node:fs/promises"
import type { EngineHistory, Message } from "@sma1lboy/rove-core/types/engine.ts"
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

export const codexHistoryReader: EngineHistoryReader = {
  listSessionIdsForWorktree: (worktree) => listSessionIdsForWorktree(worktree),
  readHistory: (sessionId) => readHistory(sessionId),
  readUsageSnapshot: async (sessionId) => (await readHistoryWithMetrics(sessionId)).usageMetrics,
  transcriptPath: async (sessionId) => (await findRolloutFile(sessionId)) ?? null,
  latestTranscriptMtimeForWorktree: (worktree) => latestTranscriptMtimeForWorktree(worktree),
}
