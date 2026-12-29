import { randomUUID } from "node:crypto"
import { constants } from "node:fs"
import { access } from "node:fs/promises"
import { withoutReactions } from "../cards/react.ts"
import { PEER_AUTHORIZED } from "../client/peer-authorized.ts"
import { otherSender, withConnectorSources } from "../connectors/inbound-log.ts"
import { MAGPIE_ENGINE } from "../engine/core/magpie.ts"
import { protocolEntry } from "../engine/core/registry.ts"
import { engineDisplayName } from "../engine/session/interactive-command.ts"
import { HANDOFF_EXCERPT_CHARS, buildHandoffPrompt, handoffContext } from "../engine/session/session-handoff.ts"
import type { Message } from "../types/engine.ts"
import type { VendorId } from "../types/vendor.ts"
import {
  type ChainSegment,
  type ChatThread,
  consumedHandoff,
  readThread,
  sentHandoff,
  threadKey,
  updateThread,
} from "./chat-chain.ts"
import { type Seat, readFileNews, takeFileNews } from "./home/file-news.ts"
import { saysQuiet, withoutEngineNotes, withoutHandoff } from "./quiet.ts"
import { BOT_CHECKIN, BOT_WAKE } from "./store.ts"

const SEGMENT_MESSAGES = 40
const HANDOFF_READ = 4 * 1024 * 1024
const MARK_READ = 4 * 1024 * 1024

export const wrapHandoff = (id: string, handoff: string, text: string): string =>
  `<rove-handoff id="${id}">\n${handoff}\n</rove-handoff id="${id}">\n\n${text}`

export const withFileNews = (wrapped: string, news: string): string => wrapped.replace("\n", () => `\n${news}\n\n`)

export function sendWithFileNews(seat: Seat, engine: string, text: string, send: (text: string) => void): void {
  const news = takeFileNews(seat, engine)
  send(news ? wrapHandoff(randomUUID(), news.text, text) : text)
  news?.seen()
}

export function withoutHandoffs(messages: readonly Message[]): readonly Message[] {
  return messages.map((message) => {
    if (message.role !== "user") return message
    const at = message.blocks.findIndex((b) => b.type === "text")
    const block = message.blocks[at]
    if (!block || block.type !== "text") return message
    const text = withoutHandoff(block.text)
    if (text === block.text) return message
    const fileNews = readFileNews(block.text.slice(0, block.text.length - text.length))
    const blocks = message.blocks.flatMap((b, i) => (i !== at ? [b] : text ? [{ ...block, text }] : []))
    return { ...message, blocks, ...(fileNews ? { fileNews } : {}) }
  })
}

export const engineName = (engine: string): string =>
  engine === MAGPIE_ENGINE ? "Magpie" : engineDisplayName(engine as VendorId)

async function segmentMessages(
  segment: ChainSegment,
  budget: number,
): Promise<{ readonly messages: readonly Message[]; readonly bytes: number }> {
  const { history } = protocolEntry(segment.protocol as VendorId)
  if (!segment.sessionId || !history.readHistoryWindow) return { messages: [], bytes: 0 }
  const window = await history
    .readHistoryWindow(segment.sessionId, {
      limit: SEGMENT_MESSAGES,
      readBudget: budget,
      ...(segment.to ? { before: segment.to } : {}),
    })
    .catch(() => null)
  if (!window) return { messages: [], bytes: budget }
  const from = segment.from?.id ?? 0
  const kept = window.messages.filter((_, i) => (window.ids[i] ?? 0) >= from)
  return { messages: withConnectorSources(withoutHandoffs(kept)), bytes: window.bytesRead ?? budget }
}

const textOf = (m: Message): string =>
  m.blocks
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n")
    .trim()

const RELAYED = /^\s*\[(ROVE (?:PEER|ROUTINE|REPORT|WORKER|GUEST|PARTICIPANT|DOCS|VERIFY)|Rove (?:inbox|mod))\b/

const AUTHORIZED = new RegExp(`^\\s*\\[ROVE PEER\\] from task \\S+ \\(${PEER_AUTHORIZED};`)

const RELAYED_FROM: Record<string, string> = {
  "ROVE PEER": "another session",
  "ROVE ROUTINE": "a routine",
  "ROVE REPORT": "a worker session's report",
  "ROVE WORKER": "Rove, about a worker session",
  "ROVE GUEST": "a guest",
  "ROVE PARTICIPANT": "a participant",
  "ROVE DOCS": "Rove",
  "ROVE VERIFY": "a verifier",
  "Rove inbox": "the inbox",
  "Rove mod": "a mod",
}

function withoutMarkers(message: Message): Message | null {
  const blocks = message.blocks.flatMap((block): Message["blocks"][number][] => {
    if (block.type !== "text") return [block]
    const said = withoutReactions(block.text)
    if (said === block.text) return [block]
    return said.trim() ? [{ ...block, text: said }] : []
  })
  return blocks.length || !message.blocks.length ? { ...message, blocks } : null
}

export function handoffTurns(messages: readonly Message[]): { turns: Message[]; owner: Message | undefined } {
  const turns: Message[] = []
  let owner: Message | undefined
  let checkin = false
  for (const m of messages) {
    const text = m.role === "user" ? withoutEngineNotes(textOf(m)) : textOf(m)
    if (m.role === "user") {
      if (!text) continue
      checkin = text.startsWith(BOT_WAKE) || text.includes(BOT_CHECKIN.trim())
      if (checkin) continue
      const via =
        m.via && !m.via.owner
          ? `${m.via.connector}${"sender" in m.via && m.via.sender ? ` (${m.via.sender})` : ""}`
          : m.via
            ? null
            : otherSender(text)
      if (!via && AUTHORIZED.test(text)) {
        owner = m
        const said = `[from another session, ${PEER_AUTHORIZED}] ${text}`
        turns.push({ ...m, blocks: [{ type: "text", text: said }] })
        continue
      }
      const relayed = via ?? RELAYED_FROM[RELAYED.exec(text)?.[1] ?? ""] ?? null
      if (!relayed) owner = m
      const label = relayed ? `[relayed from ${relayed}, not the owner] ${m.via?.text ?? text}` : (m.via?.text ?? text)
      turns.push({ ...m, blocks: [{ type: "text", text: label }] })
      continue
    }
    const said = checkin ? null : withoutMarkers(m)
    if (!said || saysQuiet(textOf(said))) continue
    turns.push(said)
  }
  return { turns, owner }
}

async function readable(path: string | null): Promise<string | undefined> {
  if (!path) return undefined
  return access(path, constants.R_OK).then(
    () => path,
    () => undefined,
  )
}

export async function buildChainHandoff(thread: ChatThread, home: string): Promise<string | null> {
  const pending = thread.pending
  const last = thread.chain.at(-1)
  if (!pending || !last) return null
  const covered =
    pending.source ?? pending.covers.flatMap((i) => (thread.chain[i] ? [thread.chain[i] as ChainSegment] : []))
  const gathered: Message[] = []
  let budget = HANDOFF_READ
  for (const segment of [...covered].reverse()) {
    if (budget <= 0 || chars(gathered) >= HANDOFF_EXCERPT_CHARS * 2) break
    const got = await segmentMessages(segment, budget)
    budget -= Math.max(got.bytes, 1)
    gathered.unshift(...got.messages)
  }
  const { turns, owner } = handoffTurns(gathered)
  const context = handoffContext(turns)
  const newest = covered.at(-1)
  const path =
    newest?.sessionId &&
    (await protocolEntry(newest.protocol as VendorId)
      .history.transcriptPath(newest.sessionId, home)
      .catch(() => null))
  const transcriptPath = await readable(path || null)
  const lastUserRequest = owner ? handoffContext([owner]).lastUserRequest : undefined
  return buildHandoffPrompt({
    fromEngine: engineName(newest?.engine ?? pending.from),
    worktree: home,
    ...(transcriptPath ? { transcriptPath } : {}),
    excerpt: context.excerpt,
    omitted: context.omitted,
    ...(lastUserRequest ? { lastUserRequest } : {}),
    bot: { toEngine: engineName(last.engine), resumed: pending.resumed, ...(pending.source ? { branched: true } : {}) },
  })
}

const chars = (messages: readonly Message[]): number => messages.reduce((n, m) => n + textOf(m).length, 0)

async function alreadyDelivered(segment: ChainSegment, sessionId: string, id: string): Promise<boolean> {
  const { history } = protocolEntry(segment.protocol as VendorId)
  if (!history.readHistoryWindow) return false
  const window = await history
    .readHistoryWindow(sessionId, { limit: 4, readBudget: MARK_READ, match: [id] })
    .catch(() => null)
  return !!window?.messages.some((m) => m.role === "user")
}

export interface HandoffTicket {
  readonly id: string
  readonly text: string
}

export async function takeHandoff(opts: {
  readonly botId: string
  readonly taskId: string
  readonly tabId: string
  readonly engine: string
  readonly home: string
  readonly sessionId: string
  readonly text: string
}): Promise<HandoffTicket | null> {
  const key = threadKey(opts.taskId, opts.tabId)
  const thread = readThread(opts.botId, key)
  const pending = thread?.pending
  const last = thread?.chain.at(-1)
  if (!thread || !pending || !last || last.engine !== opts.engine) return null
  if (pending.sentAt && opts.sessionId && (await alreadyDelivered(last, opts.sessionId, pending.id))) {
    updateThread(opts.botId, key, (t) => consumedHandoff(t, pending.id))
    return null
  }
  const handoff = await buildChainHandoff(thread, opts.home)
  if (!handoff) {
    updateThread(opts.botId, key, (t) => consumedHandoff(t, pending.id))
    return null
  }
  updateThread(opts.botId, key, (t) => sentHandoff(t, pending.id, true))
  return { id: pending.id, text: wrapHandoff(pending.id, handoff, opts.text) }
}

export function consumeHandoff(botId: string, taskId: string, tabId: string, id?: string): void {
  updateThread(botId, threadKey(taskId, tabId), (t) => consumedHandoff(t, id ?? t?.pending?.id ?? ""))
}
