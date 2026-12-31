import { createHash } from "node:crypto"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { SEGMENT_SPAN } from "@sma1lboy/rove-core/bots/chat-chain.ts"
import { withoutHandoffs } from "@sma1lboy/rove-core/bots/chat-handoff.ts"
import { withConnectorSources } from "@sma1lboy/rove-core/connectors/inbound-log.ts"
import type { HistoryWindow } from "@sma1lboy/rove-core/engine/history/history-window.ts"
import { promptAttachmentsDir } from "@sma1lboy/rove-core/env.ts"
import type { ContentBlock, Message } from "@sma1lboy/rove-core/types/engine.ts"
import type { PtySessionExit } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { terminalRows } from "@sma1lboy/rove-daemon/daemon/tasks/terminal-rows.ts"
import { ApiError } from "../verbs/types.ts"
import type { ChainRead } from "./read-output-chain.ts"

export const DEFAULT_PAGE_MESSAGES = 40
export const MAX_PAGE_MESSAGES = 50
const PAGE_BYTE_BUDGET = 128 * 1024
export const STRING_CLIP_CHARS = 16 * 1024
export const DEFAULT_TAIL_LINES = 40
export const TERMINAL_TAIL_LINES = 200
export const TERMINAL_TAIL_BYTES = 64 * 1024

type ReadSource = "history" | "terminal"
export type ReadSourceArg = "auto" | ReadSource
export type FallbackReason = "engine_unsupported" | "history_missing" | "history_unreadable" | "pty_host_unreachable"

export interface ReadOutputEnvelope {
  readonly taskId: string
  readonly source: ReadSource
  readonly history?: {
    readonly sessionId: string
    readonly messages: readonly unknown[]
    readonly returnedMessageCount: number
    readonly totalMessages?: number
    readonly firstIndex: number
    readonly limited: boolean
  }
  readonly terminal?: {
    readonly tail: readonly string[]
    readonly truncated: boolean
    readonly live: boolean
    readonly exit?: PtySessionExit | null
    readonly tab?: string
  }
  readonly cursor: string | null
  readonly olderCursor: string | null
  readonly fallbackReason: FallbackReason | null
  readonly warnings: readonly string[]
}

type HistoryCursor = {
  v: 1
  task: string
  src: "history"
  sid: string
  idx: number
  ln?: number
  older?: true
  tab?: string
  seg?: number
  end?: true
}
type TerminalCursor = {
  v: 1
  task: string
  src: "terminal"
  pid: number | null
  off: number
  fr: FallbackReason | null
  tab?: string
}
export type Cursor = HistoryCursor | TerminalCursor
export type { HistoryCursor, TerminalCursor }

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url")
}

export function decodeCursor(raw: string, taskId: string): Cursor {
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"))
  } catch {
    throw new ApiError("invalid cursor (not a read-output cursor)", "CURSOR_INVALID")
  }
  const c = parsed as Partial<Cursor>
  const shapeOk =
    c !== null &&
    typeof c === "object" &&
    c.v === 1 &&
    typeof c.task === "string" &&
    (c.tab === undefined || typeof c.tab === "string") &&
    ((c.src === "history" &&
      typeof (c as HistoryCursor).sid === "string" &&
      typeof (c as HistoryCursor).idx === "number") ||
      (c.src === "terminal" && typeof (c as TerminalCursor).off === "number"))
  if (!shapeOk) throw new ApiError("invalid cursor (unknown version or shape)", "CURSOR_INVALID")
  if (c.task !== taskId) {
    throw new ApiError(`cursor belongs to task ${c.task}, not ${taskId}`, "CURSOR_TASK_MISMATCH")
  }
  return c as Cursor
}

function clipMiddle(value: string): string {
  if (value.length <= STRING_CLIP_CHARS) return value
  const points = [...value]
  const left = points.length - STRING_CLIP_CHARS
  if (left <= 0) return value
  const half = STRING_CLIP_CHARS / 2
  return `${points.slice(0, half).join("")}…[${left} chars clipped]…${points.slice(-half).join("")}`
}

export function clipStrings(value: unknown): unknown {
  if (typeof value === "string") return clipMiddle(value)
  if (Array.isArray(value)) return value.map(clipStrings)
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) out[k] = clipStrings(v)
    return out
  }
  return value
}

const IMAGE_EXT: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
}

function stashInlineImages(message: Message): Message {
  if (!message.blocks.some((b) => b.type === "image" && "data" in b)) return message
  return { ...message, blocks: message.blocks.flatMap(stashImage) }
}

function stashImage(block: ContentBlock): ContentBlock[] {
  if (block.type !== "image" || !("data" in block)) return [block]
  const ext = IMAGE_EXT[block.mediaType]
  if (!ext) return []
  const dir = promptAttachmentsDir()
  const path = join(dir, `transcript-${createHash("sha256").update(block.data).digest("hex").slice(0, 32)}.${ext}`)
  try {
    if (!existsSync(path)) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(path, Buffer.from(block.data, "base64"))
    }
  } catch {
    return []
  }
  return [{ type: "image", path, ...(block.callId ? { callId: block.callId } : {}) }]
}

export interface HistoryPage {
  readonly page: readonly unknown[]
  readonly start: number
  readonly end: number
  readonly limited: boolean
}

export function buildHistoryPage(
  messages: readonly Message[],
  at: { readonly from: number } | { readonly before: number },
  limit: number,
): HistoryPage {
  const forward = "from" in at
  const page: unknown[] = []
  let bytes = 0
  let limited = false
  let i = forward ? at.from : at.before - 1
  for (; forward ? i < messages.length : i >= 0; forward ? i++ : i--) {
    if (page.length >= limit) break
    const clipped = clipStrings(stashInlineImages(messages[i] as Message))
    const size = JSON.stringify(clipped).length
    if (page.length > 0 && bytes + size > PAGE_BYTE_BUDGET) {
      limited = true
      break
    }
    page.push(clipped)
    bytes += size
  }
  if (forward) return { page, start: at.from, end: i, limited }
  page.reverse()
  return { page, start: i + 1, end: at.before, limited }
}

export interface TerminalTail {
  readonly tail: readonly string[]
  readonly truncated: boolean
}

export function boundedTail(text: string, maxLines: number = TERMINAL_TAIL_LINES, cols?: number): TerminalTail {
  const lines = terminalRows(text, { cols })
  while (lines.length > 0 && lines[lines.length - 1]?.trim() === "") lines.pop()
  let start = Math.max(0, lines.length - Math.min(maxLines, TERMINAL_TAIL_LINES))
  let bytes = 0
  for (let i = lines.length - 1; i >= start; i--) {
    bytes += (lines[i]?.length ?? 0) + 1
    if (bytes > TERMINAL_TAIL_BYTES && i < lines.length - 1) {
      start = i + 1
      break
    }
  }
  return { tail: lines.slice(start), truncated: start > 0 }
}

export interface TerminalPeekPage {
  readonly pid: number | null
  readonly offset: number
  readonly text: string
  readonly cols?: number
  readonly sinceValid: boolean
  readonly live: boolean
  readonly exit?: PtySessionExit | null
}

export function historyEnvelope(
  input: { readonly taskId: string; readonly tab?: string },
  sessionId: string,
  window: HistoryWindow,
  forward: boolean,
  limit: number,
  chain?: ChainRead,
): ReadOutputEnvelope {
  const pieces = chain?.pieces ?? [{ seg: 0, sessionId, window }]
  const flat = pieces.flatMap((piece) =>
    piece.window.messages.map((message, i) => ({
      message,
      piece,
      id: piece.window.ids[i] as number,
      ln: piece.window.lines[i] as number,
      place: piece.window.places?.[i] ?? (piece.window.ids[i] as number),
    })),
  )
  const oldest = pieces[0] as (typeof pieces)[number]
  const newest = pieces.at(-1) as (typeof pieces)[number]
  const result = buildHistoryPage(
    withConnectorSources(withoutHandoffs(flat.map((f) => f.message))),
    forward ? { from: 0 } : { before: flat.length },
    limit,
  )
  const { page, limited, start, end } = result
  const cursorAt = (piece: (typeof pieces)[number], at: { idx: number; ln: number }, older?: true) =>
    encodeCursor({
      v: 1,
      task: input.taskId,
      src: "history",
      sid: piece.sessionId,
      tab: input.tab,
      ...(chain ? { seg: piece.seg } : {}),
      ...at,
      ...(older ? { older } : {}),
    })
  const startAt = flat[start]
  const endAt = flat[end]
  const indexOf = (piece: (typeof pieces)[number], id: number) => segmentIndex(piece.seg, id)
  const prev = chain?.prev
  const { total } = newest.window
  return {
    taskId: input.taskId,
    source: "history",
    history: {
      sessionId,
      messages: page.map((message, i) => {
        const f = flat[start + i] as (typeof flat)[number]
        return { ...(message as object), index: indexOf(f.piece, f.place) }
      }),
      returnedMessageCount: page.length,
      ...(total === undefined || chain ? {} : { totalMessages: total }),
      firstIndex: startAt ? indexOf(startAt.piece, startAt.place) : indexOf(newest, newest.window.next.id),
      limited: limited || pieces.some((p) => p.window.limited),
    },
    cursor: endAt
      ? cursorAt(endAt.piece, { idx: endAt.id, ln: endAt.ln })
      : cursorAt(newest, { idx: newest.window.next.id, ln: newest.window.next.line }),
    olderCursor:
      start > 0 && startAt
        ? cursorAt(startAt.piece, { idx: startAt.id, ln: startAt.ln }, true)
        : oldest.window.hasOlder
          ? cursorAt(
              oldest,
              startAt?.piece === oldest
                ? { idx: startAt.id, ln: startAt.ln }
                : { idx: oldest.window.first.id, ln: oldest.window.first.line },
              true,
            )
          : prev
            ? encodeCursor({
                v: 1,
                task: input.taskId,
                src: "history",
                sid: prev.sessionId,
                tab: input.tab,
                seg: prev.seg,
                idx: 0,
                end: true,
                older: true,
              })
            : null,
    fallbackReason: null,
    warnings: [],
  }
}

export const segmentIndex = (seg: number, id: number): number => seg * SEGMENT_SPAN + id
