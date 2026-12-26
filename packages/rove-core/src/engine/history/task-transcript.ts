import { constants } from "node:fs"
import { open } from "node:fs/promises"
import type { EngineHistoryReader } from "../core/registry.ts"

export interface TranscriptOrigin {
  readonly staleSessionId?: string
  readonly prompt?: string
  readonly loadPrompt?: () => Promise<string | undefined>
  readonly createdAt?: string
}

export const START_WINDOW_MS = 120_000

export async function matchFirstInput(
  origin: TranscriptOrigin,
  candidates: readonly string[],
  first: (id: string) => Promise<{ text: string; timestamp: string } | undefined>,
): Promise<string | null> {
  const prompt = origin.prompt?.trim()
  const start = Date.parse(origin.createdAt ?? "")
  if (!prompt || !Number.isFinite(start)) return null
  let match: string | null = null
  for (const id of candidates) {
    const input = await first(id).catch(() => undefined)
    if (input?.text.trim() !== prompt) continue
    const distance = Math.abs(Date.parse(input.timestamp) - start)
    if (!Number.isFinite(distance) || distance > START_WINDOW_MS) continue
    if (match) return null
    match = id
  }
  return match
}

export async function transcriptPrefix(path: string, maxBytes = 512 * 1024): Promise<string> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    if (!(await file.stat()).isFile()) return ""
    const buffer = Buffer.allocUnsafe(maxBytes)
    const { bytesRead } = await file.read(buffer)
    return buffer.toString("utf8", 0, bytesRead)
  } finally {
    await file.close()
  }
}

export const withLoadedPrompt = async (origin: TranscriptOrigin): Promise<TranscriptOrigin> =>
  origin.loadPrompt ? { ...origin, prompt: await origin.loadPrompt() } : origin

export async function taskSessionId(
  reader: EngineHistoryReader,
  worktree: string,
  origin?: TranscriptOrigin,
  tabId = "tab-1",
): Promise<string | null> {
  if (reader.matchSession) {
    if (tabId !== "tab-1" || !origin) return null
    return reader.matchSession(worktree, await withLoadedPrompt(origin))
  }
  return (await reader.listSessionIdsForWorktree(worktree)).at(-1) ?? null
}
