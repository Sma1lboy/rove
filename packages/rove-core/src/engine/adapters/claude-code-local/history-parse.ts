import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { isJsonlLineWithinBound } from "../../history/file-bounds"
import { createAppendParseCache, sortByTimestamp } from "../../history/history-cache"
import type { JsonlFold } from "../../history/history-window.ts"
import { STOP } from "../../history/transcript-tail.ts"
import { untagged } from "../../history/untag.ts"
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
  scheduled: boolean
}

interface WindowState extends ParseState {
  known: Set<string>
  gap: number
}

function foldChunk(chunk: string, prev: ParseState, sessionId: string, unknown?: LooksBack): ParseState {
  const last = prev.messages.at(-1)
  const { messages, earlier, side, scheduled } = parseLines(chunk, sessionId, prev.side, last, prev.scheduled, unknown)
  if (!messages.length && earlier === last && side === prev.side && scheduled === prev.scheduled) return prev
  const before = earlier && earlier !== last ? [...prev.messages.slice(0, -1), earlier] : prev.messages
  return { messages: before.concat(messages), side, scheduled }
}

type LooksBack = (record: Record<string, unknown>) => void

function looksBack(state: WindowState): LooksBack {
  return ({ uuid, parentUuid, type }) => {
    const sure = typeof parentUuid !== "string" || state.known.has(parentUuid)
    if (!sure) state.gap = state.messages.length + 1
    if (typeof uuid === "string" && (sure || type === "user")) state.known.add(uuid)
  }
}

const initialState = (): ParseState => ({ messages: [], side: new Set(), scheduled: false })

const cache = createAppendParseCache<ParseState, string>({ initial: initialState, parseChunk: foldChunk })

export const claudeFold = (sessionId: string): JsonlFold<WindowState> => ({
  initial: () => ({ ...initialState(), known: new Set(), gap: 0 }),
  step: (line, state) => Object.assign(state, foldChunk(line, state, sessionId, looksBack(state))),
  messages: (state) => state.messages,
  gap: (state) => state.gap,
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
  earlierIn?: Message,
  scheduledIn = false,
  looksBack?: LooksBack,
): { messages: Message[]; earlier?: Message; side: ReadonlySet<string>; scheduled: boolean } {
  const out: Message[] = []
  let side = sideIn
  let scheduled = scheduledIn
  let earlier = earlierIn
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
    looksBack?.(parsed)
    const before = side
    side = trackClaudeSideRequest(parsed, side)
    if (side !== before) continue
    if (parsed.turnOrigin === "scheduled" || parsed.turnOrigin === "task_notification") {
      scheduled = true
      if (parsed.isMeta === true) continue
    }
    const images = claudeImageSources(parsed)
    if (images) {
      const prev = out.at(-1) ?? earlier
      const inline = prev?.blocks.some((b) => b.type === "image" && "data" in b && !b.callId)
      if (prev?.role !== "user" || inline) continue
      const shown = { ...prev, blocks: [...prev.blocks, ...images] }
      if (out.length > 0) out[out.length - 1] = shown
      else earlier = shown
      continue
    }
    const found = extractMessage(parsed, sessionId)
    if (!found) continue
    const msg = scheduled ? { ...found, scheduled: true as const } : found
    scheduled = false
    const last = parsed.type === "attachment" ? (out.at(-1) ?? earlier) : undefined
    out.push(...untagged(last && msg.timestamp < last.timestamp ? { ...msg, timestamp: last.timestamp } : msg))
  }
  return { messages: out, earlier, side, scheduled }
}

const INTERRUPTED = /^\[Request interrupted by user[^\]]*\]$/
const PASTE = /<pasted_content id="([^"]*)">\n?([\s\S]*?)\n?<\/pasted_content id="\1">/g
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

  const role = record.isApiErrorMessage === true ? "system" : inner.role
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
  const typed =
    record.type === "user" && role === "user" && blocks.some((b) => b.type === "text" && !INTERRUPTED.test(b.text))
  const ref = typed && typeof record.uuid === "string" ? { ref: record.uuid } : {}
  return usage
    ? { role, blocks, timestamp: ts, sessionId: sid, usage }
    : { role, blocks, timestamp: ts, sessionId: sid, ...ref }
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

export function lastContextTokens(record: Record<string, unknown>): number | typeof STOP | undefined {
  if (record.type === "system" && record.subtype === "compact_boundary") {
    const meta = isObject(record.compactMetadata) ? record.compactMetadata : {}
    return typeof meta.postTokens === "number" && meta.postTokens > 0 ? meta.postTokens : STOP
  }
  if (isSyntheticClaudeRecord(record)) return undefined
  const inner = isObject(record.message) ? record.message : record
  if (inner.role !== "assistant") return undefined
  const usage = extractUsage(inner.usage)
  if (!usage) return undefined
  return (
    usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) || undefined
  )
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
