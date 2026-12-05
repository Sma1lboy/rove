import path from "node:path"
import { bobHistoryReaderFor } from "./bob-local/history.ts"
import * as claudeHistory from "./claude-code-local/history.ts"
import * as codexHistory from "./codex-local/history.ts"
import * as copilotHistory from "./copilot-local/history.ts"
import { readTextFileIfRegular } from "./file-bounds.ts"
import * as kimiHistory from "./kimi-local/history.ts"
import { parsePiSessionRaw } from "./pi-local/history-parse.ts"
import * as piHistory from "./pi-local/history.ts"
import type { EngineHistoryReader } from "./registry.ts"

export const EMPTY_HISTORY: EngineHistoryReader = {
  async listSessionIdsForWorktree() {
    return []
  },
  async readHistory() {
    return []
  },
  async transcriptPath() {
    return null
  },
  async latestTranscriptMtimeForWorktree() {
    return 0
  },
}

export const bobHistoryReader: EngineHistoryReader = bobHistoryReaderFor()

export const claudeHistoryReader: EngineHistoryReader = {
  async listSessionIdsForWorktree(worktree) {
    const files = await claudeHistory.listSessionFilesForWorktree(worktree)
    return [...files].sort((a, b) => a.mtimeMs - b.mtimeMs).map((f) => f.sessionId)
  },
  readHistory: (sessionId) => claudeHistory.readHistory(sessionId),
  readUsageSnapshot: (sessionId) => claudeHistory.readUsageSnapshot(sessionId),
  probeContext: (sessionId) => claudeHistory.probeSessionContext(sessionId),
  async transcriptPath(sessionId, worktree) {
    const files = await claudeHistory.listSessionFilesForWorktree(worktree)
    return files.find((f) => f.sessionId === sessionId)?.path ?? null
  },
  transcriptFile: (sessionId, worktree, home) =>
    path.posix.join(home, ".claude", "projects", claudeHistory.encodeCwd(worktree), `${sessionId}.jsonl`),
  latestTranscriptMtimeForWorktree: (worktree) => claudeHistory.latestTranscriptMtimeForWorktree(worktree),
}

export const codexHistoryReader: EngineHistoryReader = {
  listSessionIdsForWorktree: (worktree) => codexHistory.listSessionIdsForWorktree(worktree),
  readHistory: (sessionId) => codexHistory.readHistory(sessionId),
  readUsageSnapshot: async (sessionId) => (await codexHistory.readHistoryWithMetrics(sessionId)).usageMetrics,
  transcriptPath: async (sessionId) => (await codexHistory.findRolloutFile(sessionId)) ?? null,
  latestTranscriptMtimeForWorktree: (worktree) => codexHistory.latestTranscriptMtimeForWorktree(worktree),
}

export const copilotHistoryReader: EngineHistoryReader = {
  listSessionIdsForWorktree: (worktree) => copilotHistory.listSessionIdsForWorktree(worktree),
  readHistory: (sessionId) => copilotHistory.readHistory(sessionId),
  readUsageSnapshot: async (sessionId) => (await copilotHistory.readHistoryWithMetrics(sessionId)).usageMetrics,
  async transcriptPath(sessionId) {
    const dir = await copilotHistory.findSessionDir(sessionId)
    return dir ? path.join(dir, "events.jsonl") : null
  },
  latestTranscriptMtimeForWorktree: (worktree) => copilotHistory.latestTranscriptMtimeForWorktree(worktree),
}

export const kimiHistoryReader: EngineHistoryReader = {
  listSessionIdsForWorktree: (worktree) => kimiHistory.listSessionIdsForWorktree(worktree),
  readHistory: EMPTY_HISTORY.readHistory,
  transcriptPath: (sessionId) => kimiHistory.transcriptPath(sessionId),
  latestTranscriptMtimeForWorktree: (worktree) => kimiHistory.latestTranscriptMtimeForWorktree(worktree),
}

function piFamilyHistoryReader(vendor: piHistory.PiStoreVendor): EngineHistoryReader {
  return {
    listSessionIdsForWorktree: (worktree) => piHistory.listSessionIdsForWorktree(vendor, worktree),
    readHistory: (sessionId) => piHistory.readHistory(vendor, sessionId),
    readUsageSnapshot: async (sessionId) => {
      const file = await piHistory.findSessionFile(vendor, sessionId)
      if (!file) return undefined
      const raw = await readTextFileIfRegular(file)
      if (raw === null) return undefined
      return parsePiSessionRaw(file, raw, sessionId).usageMetrics
    },
    transcriptPath: (sessionId, worktree) => piHistory.transcriptPath(vendor, sessionId, worktree),
    latestTranscriptMtimeForWorktree: (worktree) => piHistory.latestTranscriptMtimeForWorktree(vendor, worktree),
  }
}

export const piHistoryReader = piFamilyHistoryReader("pi")
export const ompHistoryReader = piFamilyHistoryReader("omp")
