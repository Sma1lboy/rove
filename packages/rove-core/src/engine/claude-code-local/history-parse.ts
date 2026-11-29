/**
 * Claude JSONL → Message[]. Append-caching is sound because `parseJsonl` is
 * line-local: `parse(prefix) ++ parse(appended)` equals `parse(whole)`, and
 * `sortByTimestamp` reorders the same objects, keeping identities stable.
 */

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
  /** Side-request branch uuids; carried across chunks because a reply can land after its prompt was cached. */
  side: ReadonlySet<string>
}

const cache = createAppendParseCache<ParseState, string>({
  initial: () => ({ messages: [], side: new Set() }),
  parseChunk: (chunk, prev, sessionId) => {
    const next = parseLines(chunk, sessionId, prev.side)
    if (!next.messages.length && next.side === prev.side) return prev
    return { messages: prev.messages.concat(next.messages), side: next.side }
  },
})

/** `raw` is the full current file; an append-only change reuses the cached prefix. */
export function parseSessionRaw(filePath: string, raw: string, sessionId: string): readonly Message[] {
  return sortByTimestamp(cache(filePath, raw, sessionId).messages)
}

/** Role+content records only. */
export function parseJsonl(raw: string, sessionId: string): Message[] {
  return parseLines(raw, sessionId, new Set()).messages
}

/**
 * The only cross-line state is `side`, so `parseLines(a + b)` equals parsing `b` with `a`'s `side`, but for
 * an image row that opens `b`: its message is in `a`, and the images are dropped.
 */
function parseLines(
  raw: string,
  sessionId: string,
  sideIn: ReadonlySet<string>,
): { messages: Message[]; side: ReadonlySet<string> } {
  const out: Message[] = []
  let side = sideIn
  for (const line of raw.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    // Skip mega-lines before JSON.parse can hang on them.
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
      if (prev?.role === "user") out[out.length - 1] = { ...prev, blocks: [...prev.blocks, ...images] }
      continue
    }
    const msg = extractMessage(parsed, sessionId)
    if (msg) out.push(msg)
  }
  return { messages: out, side }
}

function extractMessage(record: Record<string, unknown>, fallbackSessionId: string): Message | null {
  // Usually { type, message: { role, content }, timestamp, sessionId }; older
  // records put role+content at the top level. Synthetic rows (flagged on the
  // OUTER record) are dropped as Claude's own title path does, or a session
  // opening with a slash command auto-titles from boilerplate.
  if (isSyntheticClaudeRecord(record)) return null

  const inner = isObject(record.message) ? (record.message as Record<string, unknown>) : record

  const role = inner.role
  if (role !== "user" && role !== "assistant" && role !== "system") return null

  if (!("content" in inner)) return null
  // Empty blocks are kept: "no renderable content" differs from "no message" (null).
  const all = normalizeClaudeContent(inner.content)
  // Text Claude Code injects into the user's turn (context, hook output), not anything typed.
  const blocks = role === "user" ? all.filter((b) => !isClaudeSystemReminder(b)) : all
  if (all.length > 0 && blocks.length === 0) return null
  // Un-flagged `<command-name>…` breadcrumb before the real prompt; not a title.
  if (role === "user" && isClaudeCommandBreadcrumb(blocks)) return null

  const ts = typeof record.timestamp === "string" ? (record.timestamp as string) : new Date().toISOString()
  const sid = typeof record.sessionId === "string" ? (record.sessionId as string) : fallbackSessionId

  const usage = extractUsage(inner.usage)
  return usage
    ? { role, blocks, timestamp: ts, sessionId: sid, usage }
    : { role, blocks, timestamp: ts, sessionId: sid }
}

/**
 * Fold usage by assistant message id, last write wins; id-less records stay distinct.
 * `last` follows the newest timestamp, with file order breaking ties or missing timestamps.
 */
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
    // Newest by timestamp is the context prompt; a record with no parseable
    // timestamp folds into the running max so the last one in file order wins.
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
