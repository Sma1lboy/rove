import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { ContentBlock } from "@sma1lboy/rove-core/types/content.ts"
import type { EngineHistory, EngineUsageSnapshot, Message } from "@sma1lboy/rove-core/types/engine.ts"
import { isJsonlLineWithinBound } from "../../history/file-bounds"
import { createAppendParseCache, sortByTimestamp } from "../../history/history-cache"
import type { JsonlFold } from "../../history/history-window.ts"
import { untagged } from "../../history/untag.ts"
import { withoutMemoryCitations } from "./citation"
import { completedTools } from "./completed"
import { codexImage, normalizeCodexContent } from "./normalize"
import { isSyntheticCodexUserRow } from "./synthetic"
import { codexUsageToSnapshot, numberOr } from "./usage"

interface CodexParseState {
  readonly calls?: ReadonlyMap<string, number>
  readonly completed?: ReadonlySet<string>
  readonly inTurn?: boolean
  readonly gap?: number
  readonly messages: readonly Message[]
  readonly latestUsage: EngineUsageSnapshot | undefined
  readonly latestUsageTimestampMs: number | null
  readonly scheduled?: boolean
}

const emptyState: CodexParseState = { messages: [], latestUsage: undefined, latestUsageTimestampMs: null }

const cache = createAppendParseCache<CodexParseState, string>({
  initial: () => emptyState,
  parseChunk: foldRolloutChunk,
})

export const codexFold = (sessionId: string): JsonlFold<CodexParseState> => ({
  initial: () => emptyState,
  step: (line, state) => foldRolloutChunk(line, state, sessionId),
  messages: (state) => state.messages,
  gap: (state) => state.gap ?? 0,
  open: ({ calls, completed, messages }, from, to) => {
    const asked = [...(calls ?? [])].filter(([id, at]) => at >= from && at < to && !completed?.has(id))
    if (asked.length === 0) return false
    const ended = new Set(
      messages.flatMap((m) => m.blocks.flatMap((b) => (b.type === "tool_result" ? [b.callId] : []))),
    )
    return asked.some(([id]) => !ended.has(id))
  },
})

export function parseRolloutRaw(filePath: string, raw: string, sessionId: string): EngineHistory {
  const state = cache(filePath, raw, sessionId)
  const messages = sortByTimestamp(state.messages)
  return { messages, ...(state.latestUsage ? { usageMetrics: state.latestUsage } : {}) }
}

export function parseJsonl(raw: string, sessionId: string): readonly Message[] {
  return foldRolloutChunk(raw, emptyState, sessionId).messages
}

export function deriveCodexUsageMetrics(raw: string): EngineUsageSnapshot | undefined {
  return foldRolloutChunk(raw, emptyState, "").latestUsage
}

function applyRolloutEventMsg(
  parsed: Record<string, unknown>,
  timestamp: string,
  sessionId: string,
  calls: Map<string, number>,
  completed: Set<string>,
  writableMessages: () => Message[],
  unknown: () => void,
): boolean {
  const event = parsed.payload
  if (!isObject(event)) return true
  if (event.type === "task_started" || event.type === "turn_started") {
    calls.clear()
    completed.clear()
  }
  if (event.type === "turn_aborted" && event.reason === "interrupted") {
    writableMessages().push({
      role: "system",
      blocks: [{ type: "interrupted" }],
      timestamp,
      sessionId,
    })
    return true
  }
  if ((event.type === "task_complete" || event.type === "turn_complete") && isObject(event.error)) {
    const text = event.error.message
    if (typeof text === "string" && text.trim()) {
      writableMessages().push({
        role: "system",
        blocks: [{ type: "text", text }],
        timestamp,
        sessionId,
      })
    }
    return true
  }
  const blocks = completedTools(event)
  if (blocks.length) {
    const id = isObject(event.item) ? event.item.id : undefined
    if (typeof id !== "string" || completed.has(id)) return true
    completed.add(id)
    const index = calls.get(id)
    const messages = writableMessages()
    const original = index === undefined ? undefined : messages[index]
    if (index !== undefined && original) messages[index] = { ...original, blocks }
    else {
      unknown()
      messages.push({ role: "assistant", blocks, timestamp, sessionId })
    }
    return true
  }
  return false
}

function foldRolloutChunk(chunk: string, prev: CodexParseState, sessionId: string): CodexParseState {
  const calls = new Map(prev.calls)
  const completed = new Set(prev.completed)
  let updatedMessages: Message[] | undefined
  const writableMessages = () => {
    updatedMessages ??= [...prev.messages]
    return updatedMessages
  }
  let latestUsage = prev.latestUsage
  let latestUsageTimestampMs = prev.latestUsageTimestampMs
  let scheduled = prev.scheduled === true
  let { inTurn, gap } = prev
  const unknown = () => {
    if (!inTurn) gap = (updatedMessages ?? prev.messages).length + 1
  }

  for (const line of chunk.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (!isJsonlLineWithinBound(trimmed)) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      continue
    }
    if (!isObject(parsed)) continue

    if (parsed.type === "response_item") {
      const payload = isObject(parsed.payload) ? parsed.payload : undefined
      if (!payload) continue
      const ts = typeof parsed.timestamp === "string" ? parsed.timestamp : new Date().toISOString()
      const item = normalizeCodexResponseItem(payload, ts, sessionId)
      if (!item) continue
      const msg = scheduled ? { ...item, scheduled: true as const } : item
      scheduled = false
      const block = msg.blocks[0]
      if (!(updatedMessages ?? prev.messages).length || (block?.type === "tool_result" && !calls.has(block.callId)))
        unknown()
      if (block?.type === "tool_call") calls.set(block.callId, (updatedMessages ?? prev.messages).length)
      if (block?.type === "tool_result" && completed.has(block.callId)) {
        if (msg.blocks.length > 1) writableMessages().push({ ...msg, blocks: msg.blocks.slice(1) })
      } else writableMessages().push(...untagged(msg))
      continue
    }

    if (parsed.type === "compacted" && typeof parsed.timestamp === "string") {
      writableMessages().push({
        role: "system",
        blocks: [{ type: "compaction" }],
        timestamp: parsed.timestamp,
        sessionId,
      })
      continue
    }

    if (parsed.type === "event_msg" && isObject(parsed.payload) && parsed.payload.type === "task_started") {
      const by = isObject(parsed.payload.turn_attribution) ? parsed.payload.turn_attribution.turn_trigger : undefined
      scheduled = by === "goal"
      inTurn = true
    }

    if (
      parsed.type === "event_msg" &&
      typeof parsed.timestamp === "string" &&
      applyRolloutEventMsg(parsed, parsed.timestamp, sessionId, calls, completed, writableMessages, unknown)
    ) {
      continue
    }

    const usageFields = codexUsageFields(parsed)
    if (!usageFields) continue
    const snapshot = codexUsageSnapshot(usageFields)
    if (!snapshot) continue
    const lastUsage = usageFields.lastUsage && codexLastUsageToMessageUsage(usageFields.lastUsage)
    if (lastUsage) {
      const messages = updatedMessages ?? prev.messages
      const index = messages.findLastIndex((message) => message.role === "assistant")
      const message = messages[index]
      if (message) writableMessages()[index] = { ...message, usage: lastUsage }
    }
    const timestampMs = typeof parsed.timestamp === "string" ? parseTimestampMs(parsed.timestamp) : null
    if (timestampMs !== null && (latestUsageTimestampMs === null || timestampMs > latestUsageTimestampMs)) {
      latestUsageTimestampMs = timestampMs
      latestUsage = snapshot
    } else if (latestUsageTimestampMs === null) {
      latestUsage = snapshot
    }
  }

  return {
    calls,
    completed,
    messages: updatedMessages ?? prev.messages,
    latestUsage,
    latestUsageTimestampMs,
    inTurn,
    gap,
    ...(scheduled ? { scheduled } : {}),
  }
}

export function codexContextFromRecord(record: Record<string, unknown>): EngineUsageSnapshot | undefined {
  const fields = codexUsageFields(record)
  return fields && codexUsageSnapshot(fields)
}

function codexUsageSnapshot(usageFields: CodexUsageFields): EngineUsageSnapshot | undefined {
  const base = codexUsageToSnapshot(usageFields.usage, { contextWindowTokens: usageFields.contextWindow })
  if (!base) return undefined
  const lastPrompt = usageFields.lastUsage ? numberOr(usageFields.lastUsage.input_tokens) : 0
  return { ...base, ...(lastPrompt > 0 ? { context_tokens: lastPrompt } : {}) }
}

interface CodexUsageFields {
  readonly usage: Record<string, unknown>
  readonly lastUsage: Record<string, unknown> | undefined
  readonly contextWindow: number | undefined
}

function codexUsageFields(parsed: Record<string, unknown>): CodexUsageFields | undefined {
  if (parsed.type === "event_msg") {
    const payload = isObject(parsed.payload) ? parsed.payload : undefined
    if (payload?.type !== "token_count") return undefined
    const info = isObject(payload.info) ? payload.info : undefined
    const usage = info && isObject(info.total_token_usage) ? info.total_token_usage : undefined
    if (!usage) return undefined
    const lastUsage = info && isObject(info.last_token_usage) ? info.last_token_usage : undefined
    const contextWindow = typeof info?.model_context_window === "number" ? info.model_context_window : undefined
    return { usage, lastUsage, contextWindow }
  }
  if (parsed.type === "turn.completed") {
    const usage = isObject(parsed.usage) ? parsed.usage : undefined
    return usage ? { usage, lastUsage: usage, contextWindow: undefined } : undefined
  }
  return undefined
}

function codexLastUsageToMessageUsage(usage: Record<string, unknown>): Message["usage"] | undefined {
  const totalInput = numberOr(usage.input_tokens)
  const cachedInput = numberOr(usage.cached_input_tokens)
  const output = numberOr(usage.output_tokens)
  if (totalInput <= 0 && output <= 0 && cachedInput <= 0) return undefined
  return {
    input_tokens: Math.max(0, totalInput - cachedInput),
    output_tokens: output,
    ...(cachedInput > 0 ? { cache_read_input_tokens: cachedInput } : {}),
  }
}

function normalizeCodexResponseItem(
  payload: Record<string, unknown>,
  timestamp: string,
  sessionId: string,
): Message | undefined {
  if (payload.type === "message") {
    const role = payload.role
    if (role !== "user" && role !== "assistant" && role !== "system") return undefined
    const blocks = normalizeCodexContent(payload.content)
    if (role === "user" && isSyntheticCodexUserRow(blocks)) return undefined
    if (role !== "assistant")
      return {
        role: role as "user" | "system",
        blocks,
        timestamp,
        sessionId,
        ...turnRef(payload, role, blocks),
      }
    const shown = withoutCitationBlocks(blocks)
    return shown.length > 0 || blocks.length === 0 ? { role, blocks: shown, timestamp, sessionId } : undefined
  }

  if (payload.type === "reasoning") return normalizeCodexReasoning(payload, timestamp, sessionId)

  if (payload.type === "function_call") {
    return normalizeCodexToolCall(payload, timestamp, sessionId, {
      name: stringOr(payload.name, "function_call"),
      input: parseMaybeJson(payload.arguments),
    })
  }
  if (payload.type === "custom_tool_call") {
    return normalizeCodexToolCall(payload, timestamp, sessionId, {
      name: stringOr(payload.name, "custom_tool_call"),
      input: parseMaybeJson(payload.input),
    })
  }
  if (payload.type === "tool_search_call") {
    return normalizeCodexToolCall(payload, timestamp, sessionId, {
      name: "tool_search_call",
      input: stripPayload(payload, ["type", "call_id", "status"]),
    })
  }

  if (payload.type === "function_call_output" || payload.type === "custom_tool_call_output") {
    return normalizeCodexToolResult(payload, timestamp, sessionId, parseMaybeJson(payload.output))
  }
  if (payload.type === "tool_search_output") {
    return normalizeCodexToolResult(payload, timestamp, sessionId, stripPayload(payload, ["type", "call_id"]))
  }

  if (
    payload.type === "web_search_call" ||
    payload.type === "image_generation_call" ||
    payload.type === "local_shell_call"
  ) {
    return normalizeSingleRecordTool(payload, timestamp, sessionId)
  }

  return undefined
}

function turnRef(payload: Record<string, unknown>, role: string, blocks: readonly ContentBlock[]): { ref?: string } {
  const about = payload.internal_chat_message_metadata_passthrough
  const turn = isObject(about) ? about.turn_id : undefined
  if (role !== "user" || typeof turn !== "string" || typeof payload.id !== "string") return {}
  return blocks.some((b) => b.type === "text") ? { ref: `${turn}/${payload.id}` } : {}
}

function withoutCitationBlocks(blocks: ContentBlock[]): ContentBlock[] {
  const from = blocks.findLastIndex((block) => block.type !== "text") + 1
  const tail = blocks.slice(from).map((block) => (block.type === "text" ? block.text : ""))
  const joined = tail.join("")
  let left = withoutMemoryCitations(joined).length
  if (left === joined.length) return blocks
  const kept: ContentBlock[] = blocks.slice(0, from)
  for (const text of tail) {
    const piece = text.slice(0, left)
    left -= piece.length
    if (left > 0 ? piece : piece.trim()) kept.push({ type: "text", text: left === 0 ? piece.trimEnd() : piece })
    if (left === 0) break
  }
  return kept
}

function normalizeCodexReasoning(
  payload: Record<string, unknown>,
  timestamp: string,
  sessionId: string,
): Message | undefined {
  const text = reasoningTextFromItem(payload)
  if (text.length === 0) return undefined
  return { role: "assistant", blocks: [{ type: "thinking", text }], timestamp, sessionId }
}

function normalizeCodexToolCall(
  payload: Record<string, unknown>,
  timestamp: string,
  sessionId: string,
  args: { readonly name: string; readonly input: unknown },
): Message | undefined {
  const callId = typeof payload.call_id === "string" ? payload.call_id : undefined
  if (!callId) return undefined
  const block: ContentBlock = {
    type: "tool_call",
    callId,
    name: args.name,
    input: args.input,
  }
  return { role: "assistant", blocks: [block], timestamp, sessionId }
}

function normalizeCodexToolResult(
  payload: Record<string, unknown>,
  timestamp: string,
  sessionId: string,
  output: unknown,
): Message | undefined {
  const callId = typeof payload.call_id === "string" ? payload.call_id : undefined
  if (!callId) return undefined
  const parts = Array.isArray(output) ? output : []
  const images = parts.flatMap((part) => {
    const image = codexImage(part)
    return image ? [{ ...image, callId }] : []
  })
  const block: ContentBlock = {
    type: "tool_result",
    callId,
    output: images.length > 0 ? parts.filter((part) => !codexImage(part)) : output,
    isError: false,
  }
  return { role: "user", blocks: [block, ...images], timestamp, sessionId }
}

const CODEX_OK_STATUSES: ReadonlySet<string> = new Set(["completed", "in_progress"])

function normalizeSingleRecordTool(
  payload: Record<string, unknown>,
  timestamp: string,
  sessionId: string,
): Message | undefined {
  const type = typeof payload.type === "string" ? payload.type : "tool"
  const callId =
    typeof payload.call_id === "string" && payload.call_id.length > 0 ? payload.call_id : `${type}:${timestamp}`
  const name = stringOr(payload.name, type)
  const input = stripPayload(payload, ["type", "call_id", "status"])
  const output = stripPayload(payload, ["type", "call_id"])
  const status = payload.status
  const isError = typeof status === "string" && !CODEX_OK_STATUSES.has(status)
  return {
    role: "assistant",
    timestamp,
    sessionId,
    blocks: [
      { type: "tool_call", callId, name, input },
      { type: "tool_result", callId, output, isError },
    ],
  }
}

function reasoningTextFromItem(item: Record<string, unknown>): string {
  const content = textFromReasoningValue(item.content)
  if (content.length > 0) return content
  const text = typeof item.text === "string" ? item.text : ""
  if (text.length > 0) return text
  return textFromReasoningValue(item.summary)
}

function textFromReasoningValue(value: unknown): string {
  if (typeof value === "string") return value
  if (!Array.isArray(value)) return ""
  const parts: string[] = []
  for (const entry of value) {
    if (typeof entry === "string") {
      parts.push(entry)
      continue
    }
    if (!isObject(entry)) continue
    const text = typeof entry.text === "string" ? entry.text : ""
    if (text.length > 0) parts.push(text)
  }
  return parts.join("")
}

function stripPayload(payload: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(payload)) {
    if (!keys.includes(key)) out[key] = value
  }
  return out
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function parseTimestampMs(value: string): number | null {
  const ms = new Date(value).getTime()
  return Number.isFinite(ms) ? ms : null
}
