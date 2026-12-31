import { readThread, syncedThread, threadKey } from "@sma1lboy/rove-core/bots/chat-chain.ts"
import { botOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { botEngine } from "@sma1lboy/rove-core/bots/session.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import type { EngineHistoryReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { structuredHistoryReader } from "@sma1lboy/rove-core/engine/history/history-loaders.ts"
import {
  type HistoryPos,
  type HistoryRange,
  type HistoryWindow,
  fullHistory,
} from "@sma1lboy/rove-core/engine/history/history-window.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"
import type { HistoryCursor } from "./read-output-page.ts"

export interface ChainPart {
  readonly reader: EngineHistoryReader | null
  readonly sessionId: string | null
  readonly from?: HistoryPos
  readonly to?: HistoryPos
}

export interface ChainPiece {
  readonly seg: number
  readonly sessionId: string
  readonly window: HistoryWindow
}

export interface ChainRead {
  readonly pieces: readonly ChainPiece[]
  readonly prev: { readonly seg: number; readonly sessionId: string } | null
}

const PAGE_READ_BUDGET = 4 * 1024 * 1024

export async function readWindow(reader: EngineHistoryReader, sessionId: string, range: HistoryRange) {
  const window = await (reader.readHistoryWindow
    ? reader.readHistoryWindow(sessionId, { ...range, readBudget: PAGE_READ_BUDGET })
    : fullHistory(await reader.readHistory(sessionId), range))
  return reader.cutter ? window : { ...window, messages: window.messages.map(refByTime) }
}

const refByTime = (message: Message): Message =>
  message.role === "user" && message.blocks.some((b) => b.type === "text")
    ? { ...message, ref: `@${Date.parse(message.timestamp)}` }
    : message

export function clipToSegment(window: HistoryWindow, from: HistoryPos | undefined): HistoryWindow {
  if (!from) return window
  const keep = window.ids.flatMap((id, i) => (Math.min(id, window.places?.[i] ?? id) >= from.id ? [i] : []))
  const atStart = keep.length < window.ids.length || window.first.line <= from.line
  return {
    ...window,
    messages: keep.map((i) => window.messages[i] as HistoryWindow["messages"][number]),
    ids: keep.map((i) => window.ids[i] as number),
    lines: keep.map((i) => window.lines[i] as number),
    ...(window.places ? { places: keep.map((i) => window.places?.[i] as number) } : {}),
    first: atStart ? from : window.first,
    hasOlder: atStart ? false : window.hasOlder,
  }
}

const readable = (
  part: ChainPart | undefined,
): part is ChainPart & { reader: EngineHistoryReader; sessionId: string } => !!part?.reader && !!part.sessionId

function previous(parts: readonly ChainPart[], seg: number): ChainRead["prev"] {
  for (let k = seg - 1; k >= 0; k--) {
    const part = parts[k]
    if (readable(part)) return { seg: k, sessionId: part.sessionId }
  }
  return null
}

async function backFrom(
  parts: readonly ChainPart[],
  seg: number,
  before: HistoryPos | undefined,
  limit: number,
): Promise<ChainRead | null> {
  const pieces: ChainPiece[] = []
  let got = 0
  for (let k = seg, at = before; k >= 0 && got < limit; k--, at = undefined) {
    const part = parts[k]
    if (!readable(part)) continue
    const end = at ?? part.to
    const window = clipToSegment(
      await readWindow(part.reader, part.sessionId, { limit: limit - got, ...(end ? { before: end } : {}) }),
      part.from,
    )
    if (window.messages.length === 0 && !window.hasOlder && pieces.length > 0) continue
    pieces.unshift({ seg: k, sessionId: part.sessionId, window })
    got += window.messages.length
    if (window.hasOlder) break
  }
  const oldest = pieces[0]
  return oldest ? { pieces, prev: previous(parts, oldest.seg) } : null
}

export const chainLatest = (parts: readonly ChainPart[], limit: number): Promise<ChainRead | null> =>
  backFrom(parts, parts.length - 1, undefined, limit)

export async function chainContinue(
  parts: readonly ChainPart[],
  cursor: HistoryCursor,
  limit: number,
): Promise<ChainRead | "moved"> {
  const seg = cursor.seg ?? parts.length - 1
  const part = parts[seg]
  if (!readable(part) || part.sessionId !== cursor.sid) return "moved"
  const pos = cursor.end ? undefined : { id: cursor.idx, line: cursor.ln ?? cursor.idx }
  if (cursor.older) return (await backFrom(parts, seg, pos, limit)) ?? "moved"
  if (seg !== parts.length - 1 || !pos) return "moved"
  const window = clipToSegment(await readWindow(part.reader, part.sessionId, { from: pos, limit }), part.from)
  return { pieces: [{ seg, sessionId: part.sessionId, window }], prev: previous(parts, seg) }
}

export async function botChainParts(
  task: Pick<SerializedTask, "id" | "connector">,
  tabId: string | undefined,
  tabs: readonly TerminalTab[],
): Promise<readonly ChainPart[] | null> {
  if (!runsBot(task.connector)) return null
  const bot = botOfTask(task.id)
  const tab = tabId ? tabs.find((t) => t.id === tabId) : canonicalEngineTab(tabs)
  if (!bot || tab?.kind !== "engine") return null
  const engine = botEngine(bot)
  const thread = syncedThread(readThread(bot.id, threadKey(task.id, tab.id)), {
    engine,
    protocol: sessionProtocol(engine as VendorId),
    sessionId: tab.sessionId ?? null,
  })
  return Promise.all(
    thread.chain.map(async (seg) => ({
      reader: await structuredHistoryReader(sessionProtocol(seg.protocol as VendorId)),
      sessionId: seg.sessionId,
      ...(seg.from ? { from: seg.from } : {}),
      ...(seg.to ? { to: seg.to } : {}),
    })),
  )
}
