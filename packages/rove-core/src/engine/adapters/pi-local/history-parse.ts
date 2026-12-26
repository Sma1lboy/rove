import type { ContentBlock } from "@sma1lboy/rove-core/types/content.ts"
import type { EngineHistory, EngineUsageSnapshot, Message } from "@sma1lboy/rove-core/types/engine.ts"
import { expandSpilledPrompt } from "../../../lib/node/attachments.ts"
import { isJsonlLineWithinBound } from "../../history/file-bounds"
import { createAppendParseCache, sortByTimestamp } from "../../history/history-cache"
import type { JsonlFold } from "../../history/history-window.ts"
import { normalizePiContent } from "./normalize"

const ROLE_MAP: Readonly<Record<string, Message["role"]>> = {
  user: "user",
  assistant: "assistant",
  toolResult: "assistant",
  system: "system",
}

interface PiParseState {
  readonly messages: readonly Message[]
  readonly usage: EngineUsageSnapshot | undefined
}

const emptyState: PiParseState = { messages: [], usage: undefined }

const cache = createAppendParseCache<PiParseState, string>({
  initial: () => emptyState,
  parseChunk: foldChunk,
})

export const piFold = (sessionId: string): JsonlFold<PiParseState> => ({
  initial: () => emptyState,
  step: (line, state) => foldChunk(line, state, sessionId),
  messages: (state) => state.messages,
})

export function parsePiSessionRaw(filePath: string, raw: string, sessionId: string): EngineHistory {
  const state = cache(filePath, raw, sessionId)
  return { messages: sortByTimestamp(state.messages), ...(state.usage ? { usageMetrics: state.usage } : {}) }
}

export function parsePiSessionJsonl(raw: string, sessionId: string): readonly Message[] {
  return sortByTimestamp(foldChunk(raw, emptyState, sessionId).messages)
}

function foldChunk(chunk: string, prev: PiParseState, sessionId: string): PiParseState {
  let messages: Message[] | undefined
  let usage = prev.usage

  for (const line of chunk.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed || !isJsonlLineWithinBound(trimmed)) continue
    let record: unknown
    try {
      record = JSON.parse(trimmed)
    } catch {
      continue
    }
    if (!record || typeof record !== "object") continue
    const entry = record as Record<string, unknown>
    if (entry.type !== "message") continue
    const message = entry.message
    if (!message || typeof message !== "object") continue
    const m = message as Record<string, unknown>
    const role = typeof m.role === "string" ? ROLE_MAP[m.role] : undefined
    if (!role) continue

    const blocks: ContentBlock[] =
      m.role === "toolResult"
        ? [
            {
              type: "tool_result",
              callId: typeof m.toolCallId === "string" ? m.toolCallId : "",
              output: m.content,
              isError: m.isError === true,
            },
          ]
        : normalizePiContent(m.content)
    if (blocks.length === 0) continue
    const content =
      role === "user"
        ? blocks.map((block) => (block.type === "text" ? { ...block, text: expandSpilledPrompt(block.text) } : block))
        : blocks

    const usageSnapshot = role === "assistant" ? usageFromMessage(m) : undefined
    if (usageSnapshot) usage = usageSnapshot
    if (!messages) messages = [...prev.messages]
    messages.push({
      role,
      blocks: content,
      timestamp: timestampOf(entry, m),
      sessionId,
      ...(usageSnapshot ? { usage: usageSnapshot } : {}),
    })
  }

  return messages ? { messages, usage } : { messages: prev.messages, usage }
}

function timestampOf(entry: Record<string, unknown>, message: Record<string, unknown>): string {
  if (typeof entry.timestamp === "string") return entry.timestamp
  const ms = typeof message.timestamp === "number" ? message.timestamp : undefined
  return ms === undefined ? new Date(0).toISOString() : new Date(ms).toISOString()
}

export function piContextFromRecord(entry: Record<string, unknown>): EngineUsageSnapshot | undefined {
  if (entry.type !== "message" || !entry.message || typeof entry.message !== "object") return undefined
  const m = entry.message as Record<string, unknown>
  return m.role === "assistant" && normalizePiContent(m.content).length > 0 ? usageFromMessage(m) : undefined
}

function usageFromMessage(message: Record<string, unknown>): EngineUsageSnapshot | undefined {
  const usage = message.usage
  if (!usage || typeof usage !== "object") return undefined
  const u = usage as Record<string, unknown>
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0)
  const input = u.input ?? u.input_tokens
  const output = u.output ?? u.output_tokens
  if (input === undefined && output === undefined) return undefined
  const cacheRead = u.cacheRead ?? u.cache_read_input_tokens
  const cacheWrite = u.cacheWrite ?? u.cache_creation_input_tokens
  const snap = message.contextSnapshot as Record<string, unknown> | undefined
  const prompt = typeof snap?.promptTokens === "number" && snap.promptTokens > 0 ? snap.promptTokens : undefined
  const fixed = typeof snap?.nonMessageTokens === "number" ? Math.min(snap.nonMessageTokens, prompt ?? 0) : undefined
  return {
    input_tokens: num(input),
    output_tokens: num(output),
    ...(typeof cacheRead === "number" ? { cache_read_input_tokens: cacheRead } : {}),
    ...(typeof cacheWrite === "number" ? { cache_creation_input_tokens: cacheWrite } : {}),
    ...(prompt !== undefined
      ? { context_tokens: prompt }
      : num(input) + num(cacheRead) + num(cacheWrite) > 0
        ? { context_tokens: num(input) + num(cacheRead) + num(cacheWrite), context_tokens_approximate: true }
        : {}),
    ...(prompt !== undefined && fixed !== undefined
      ? {
          context_parts: [
            { key: "system", tokens: fixed },
            { key: "messages", tokens: prompt - fixed },
          ],
        }
      : {}),
  }
}
