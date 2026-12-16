import type { EngineHistoryReader } from "../core/registry.ts"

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
