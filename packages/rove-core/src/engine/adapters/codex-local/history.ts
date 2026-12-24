import { unlink } from "node:fs/promises"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { EngineHistory, Message } from "@sma1lboy/rove-core/types/engine.ts"
import { isJsonlLineWithinBound } from "../../history/file-bounds"
import { type HistoryRange, fullHistory, readJsonlWindow } from "../../history/history-window.ts"
import { START_WINDOW_MS, matchFirstInput, transcriptPrefix } from "../../history/task-transcript.ts"
import { scanJsonlFromEnd } from "../../history/transcript-tail.ts"
import { codexContextParts } from "./context-parts.ts"
import { codexContextFromRecord, codexFold, parseJsonl, parseRolloutRaw } from "./history-parse"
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
import type { EngineHistoryReader } from "../../core/registry.ts"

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
  const found = await findRolloutRaw(sessionId, deps)
  if (!found) return []
  if (!found.raw && deps === defaultHistoryDeps)
    return (await readJsonlWindow(found.file, codexFold(sessionId), { limit: 50 })).messages
  return parseRolloutRaw(found.file, found.raw, sessionId).messages
}

async function historyWindow(sessionId: string, deps: HistoryDeps, range: HistoryRange) {
  if (deps === defaultHistoryDeps) {
    const file = await findRolloutFile(sessionId, deps)
    return file ? readJsonlWindow(file, codexFold(sessionId), range) : fullHistory([], range)
  }
  const found = await findRolloutRaw(sessionId, deps)
  return fullHistory(found ? parseRolloutRaw(found.file, found.raw, sessionId).messages : [], range)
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

function codexModelOf(record: Record<string, unknown>): string | undefined {
  if (record.type !== "turn_context" || !isObject(record.payload)) return undefined
  const model = record.payload.model
  return typeof model === "string" && model.trim() ? model.trim() : undefined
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
    const model = isObject(record) ? codexModelOf(record) : undefined
    if (model) return model
  }
  return null
}

export async function readSessionModel(
  sessionId: string,
  deps: HistoryDeps = defaultHistoryDeps,
): Promise<string | null> {
  const file = await findRolloutFile(sessionId, deps)
  if (!file) return null
  if (deps !== defaultHistoryDeps) return parseCodexSessionModel(await deps.readFile(file).catch(() => ""))
  return (await scanJsonlFromEnd(file, codexModelOf).catch(() => undefined))?.value ?? null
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
    if (!file) return undefined
    const snapshot = (await scanJsonlFromEnd(file, codexContextFromRecord)).value
    if (!snapshot?.context_tokens) return snapshot
    return { ...snapshot, ...(await codexContextParts(file, snapshot.context_tokens)) }
  },
  readSessionModel: (sessionId) => readSessionModel(sessionId),
  transcriptPath: async (sessionId) => (await findRolloutFile(sessionId)) ?? null,
  latestTranscriptMtimeForWorktree: (worktree) => latestTranscriptMtimeForWorktree(worktree),
  cutter: async () => (await import("./cut.ts")).codexCutter((id) => findRolloutFile(id)),
}
