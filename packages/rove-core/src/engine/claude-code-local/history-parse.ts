import { isObject } from "@sma1lboy/rove-core/lib/is-object.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { isJsonlLineWithinBound } from "../file-bounds"
import { createAppendParseCache, sortByTimestamp } from "../history-cache"
import { normalizeClaudeContent } from "./normalize"
import {
  claudeImageSources,
  isClaudeCommandBreadcrumb,
  isClaudeSystemReminder,
  isSyntheticClaudeRecord,
  trackClaudeSideRequest,
} from "./synthetic"

interface ParseState {
  messages: readonly Message[]
  side: ReadonlySet<string>
}

const cache = createAppendParseCache<ParseState, string>({
  initial: () => ({ messages: [], side: new Set() }),
  parseChunk: (chunk, prev, sessionId) => {
    const next = parseLines(chunk, sessionId, prev.side, prev.messages.at(-1))
    if (!next.messages.length && next.side === prev.side) return prev
    return { messages: prev.messages.concat(next.messages), side: next.side }
  },
})

export function parseSessionRaw(filePath: string, raw: string, sessionId: string): readonly Message[] {
  return sortByTimestamp(cache(filePath, raw, sessionId).messages)
}

export function parseJsonl(raw: string, sessionId: string): Message[] {
  return parseLines(raw, sessionId, new Set()).messages
}

function parseLines(
  raw: string,
  sessionId: string,
  sideIn: ReadonlySet<string>,
  earlier?: Message,
): { messages: Message[]; side: ReadonlySet<string> } {
  const out: Message[] = []
  let side = sideIn
  for (const line of raw.split("\n")) {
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
    const before = side
    side = trackClaudeSideRequest(parsed, side)
    if (side !== before) continue
    const images = claudeImageSources(parsed)
    if (images) {
      const prev = out.at(-1)
      const inline = prev?.blocks.some((b) => b.type === "image" && "data" in b && !b.callId)
      if (prev?.role === "user" && !inline) out[out.length - 1] = { ...prev, blocks: [...prev.blocks, ...images] }
      continue
    }
    const msg = extractMessage(parsed, sessionId)
    const last = parsed.type === "attachment" ? (out.at(-1) ?? earlier) : undefined
    if (msg) out.push(last && msg.timestamp < last.timestamp ? { ...msg, timestamp: last.timestamp } : msg)
  }
  return { messages: out, side }
}

const PASTE = /<pasted_content id="([^"]*)">\n?([\s\S]*?)\n?<\/pasted_content id="\1">/g
// Claude Code records a multi-line paste wrapped in its own paste tags; the person sent only the body.
export const unwrapPastes = (text: string): string => text.replace(PASTE, "$2")

function extractMessage(record: Record<string, unknown>, fallbackSessionId: string): Message | null {
  if (isSyntheticClaudeRecord(record)) return null
  if (record.type === "system" && record.subtype === "compact_boundary")
    return compactionMessage(record, fallbackSessionId)

  const queued = record.type === "attachment" && isObject(record.attachment) ? record.attachment : null
  const inner =
    queued?.type === "queued_command" && typeof queued.prompt === "string"
      ? { role: "user", content: queued.prompt }
      : isObject(record.message)
        ? (record.message as Record<string, unknown>)
        : record

  const role = inner.role
  if (role !== "user" && role !== "assistant" && role !== "system") return null

  if (!("content" in inner)) return null
  const all = normalizeClaudeContent(inner.content)
  const kept =
    role === "user"
      ? all
          .filter((b) => !isClaudeSystemReminder(b))
          .map((b) => (b.type === "text" ? { ...b, text: unwrapPastes(b.text) } : b))
      : all
  const blocks = refusedByPerson(record)
    ? kept.map((b) => (b.type === "tool_result" && b.isError ? { ...b, declined: true } : b))
    : kept
  if (all.length > 0 && blocks.length === 0) return null
  if (role === "user" && isClaudeCommandBreadcrumb(blocks)) return null

  const ts = typeof record.timestamp === "string" ? (record.timestamp as string) : new Date().toISOString()
  const sid = typeof record.sessionId === "string" ? (record.sessionId as string) : fallbackSessionId

  const usage = extractUsage(inner.usage)
  return usage
    ? { role, blocks, timestamp: ts, sessionId: sid, usage }
    : { role, blocks, timestamp: ts, sessionId: sid }
}

function refusedByPerson(record: Record<string, unknown>): boolean {
  const decision = record.permissionDecision
  return (isObject(decision) && decision.source === "user_reject") || record.toolDenialKind === "user-rejected"
}

function compactionMessage(record: Record<string, unknown>, fallbackSessionId: string): Message | null {
  if (typeof record.timestamp !== "string") return null
  const meta = isObject(record.compactMetadata)
    ? record.compactMetadata
    : isObject(record.compact_metadata)
      ? record.compact_metadata
      : {}
  const raw =
    typeof meta.preTokens === "number" ? meta.preTokens : typeof meta.pre_tokens === "number" ? meta.pre_tokens : 0
  const tokensBefore = raw > 0 ? raw : undefined
  return {
    role: "system",
    blocks: [tokensBefore ? { type: "compaction", tokensBefore } : { type: "compaction" }],
    timestamp: record.timestamp,
    sessionId: typeof record.sessionId === "string" ? record.sessionId : fallbackSessionId,
  }
}

export function foldSessionUsage(raw: string): {
  byMessage: Map<string, NonNullable<Message["usage"]>>
  last: NonNullable<Message["usage"]> | undefined
} {
  const byMessage = new Map<string, NonNullable<Message["usage"]>>()
  let last: NonNullable<Message["usage"]> | undefined
  let lastAt = Number.NEGATIVE_INFINITY
  let anon = 0
  for (const line of raw.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed || !isJsonlLineWithinBound(trimmed)) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      continue
    }
    if (!isObject(parsed) || isSyntheticClaudeRecord(parsed)) continue
    const inner = isObject(parsed.message) ? (parsed.message as Record<string, unknown>) : parsed
    if (inner.role !== "assistant") continue
    const usage = extractUsage(inner.usage)
    if (!usage) continue
    const id = typeof inner.id === "string" && inner.id ? inner.id : `#anon-${anon++}`
    byMessage.set(id, usage)
    const at = typeof parsed.timestamp === "string" ? Date.parse(parsed.timestamp) : Number.NaN
    const ts = Number.isFinite(at) ? at : lastAt
    if (ts >= lastAt) {
      last = usage
      lastAt = ts
    }
  }
  return { byMessage, last }
}

function extractUsage(v: unknown): Message["usage"] {
  if (!isObject(v)) return undefined
  const inTok = typeof v.input_tokens === "number" ? v.input_tokens : undefined
  const outTok = typeof v.output_tokens === "number" ? v.output_tokens : undefined
  if (inTok === undefined || outTok === undefined) return undefined
  const cacheRead = typeof v.cache_read_input_tokens === "number" ? v.cache_read_input_tokens : undefined
  const cacheCreate = typeof v.cache_creation_input_tokens === "number" ? v.cache_creation_input_tokens : undefined
  return {
    input_tokens: inTok,
    output_tokens: outTok,
    ...(cacheRead !== undefined ? { cache_read_input_tokens: cacheRead } : {}),
    ...(cacheCreate !== undefined ? { cache_creation_input_tokens: cacheCreate } : {}),
  }
}
