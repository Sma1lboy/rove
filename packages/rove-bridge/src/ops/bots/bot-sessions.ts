import { open, realpath, stat } from "node:fs/promises"
import {
  type ChainSegment,
  type ChatThread,
  readThread,
  resumedThread,
  threadKey,
} from "@sma1lboy/rove-core/bots/chat-chain.ts"
import { handoffTurns, withoutHandoffs } from "@sma1lboy/rove-core/bots/chat-handoff.ts"
import { botChats } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { type BotRecord, botHome, getBot } from "@sma1lboy/rove-core/bots/store.ts"
import { withoutReactions } from "@sma1lboy/rove-core/cards/react.ts"
import { listSessionFilesForWorktree } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { MAGPIE_ENGINE } from "@sma1lboy/rove-core/engine/core/magpie-bot.ts"
import { magpieSessions } from "@sma1lboy/rove-core/engine/core/magpie-sessions.ts"
import { headlessEngineIds, protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { markdownAsPlain } from "@sma1lboy/rove-core/lib/pure/display/markdown-plain.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { heldBack } from "../../feeds/bot-lines.ts"
import { resumable } from "./bot-engine-switch.ts"

const EDGE = 512 * 1024
const TAIL_READ = 512 * 1024
const LIST_MAX = 30
const SAID_CHARS = 140
const SAID_BACK = 50

export type SessionBlock = "ambiguous" | "unsupported" | "model"

export interface PastSession {
  readonly sessionId: string
  readonly engine: string
  readonly at: number
  readonly said: string
  readonly current: boolean
  readonly model?: string
  readonly blocked?: SessionBlock
}

async function edges(path: string): Promise<string[]> {
  const file = await open(path, "r")
  try {
    const { size } = await file.stat()
    const read = async (at: number, length: number) => {
      const buf = Buffer.alloc(length)
      const { bytesRead } = await file.read(buf, 0, length, at)
      return buf.subarray(0, bytesRead).toString("utf8")
    }
    const head = await read(0, Math.min(EDGE, size))
    const tail = size > EDGE ? await read(Math.max(EDGE, size - EDGE), Math.min(EDGE, size - EDGE)) : ""
    return [...head.split("\n"), ...tail.split("\n")]
  } finally {
    await file.close()
  }
}

export async function claudeOwned(path: string, sessionId: string, homes: readonly string[]): Promise<boolean> {
  for (const line of await edges(path).catch(() => [])) {
    if (!line.includes(sessionId)) continue
    try {
      const row = JSON.parse(line) as { type?: string; sessionId?: string; cwd?: string; isSidechain?: boolean }
      if ((row.type === "user" || row.type === "assistant") && row.sessionId === sessionId && row.isSidechain !== true)
        return typeof row.cwd === "string" && homes.includes(row.cwd)
    } catch {}
  }
  return false
}

const textOf = (m: Message): string =>
  m.blocks
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n")
    .trim()

async function lastSaid(protocol: string, sessionId: string): Promise<string> {
  const history = protocolEntry(protocol as VendorId).history
  if (!history.readHistoryWindow) return ""
  const window = await history
    .readHistoryWindow(sessionId, { limit: SAID_BACK, readBudget: TAIL_READ })
    .catch(() => null)
  const messages = window?.messages ?? []
  const held = heldBack(messages, { more: messages.length >= SAID_BACK })
  const { turns } = handoffTurns(withoutHandoffs(messages.filter((m) => !held.has(m))))
  const raw =
    turns.map((m) => (m.role === "assistant" ? withoutReactions(textOf(m)).trim() : textOf(m))).findLast(Boolean) ?? ""
  const said = markdownAsPlain(raw, SAID_CHARS * 16)
    .replace(/\s+/g, " ")
    .trim()
  return said.length > SAID_CHARS ? `${said.slice(0, SAID_CHARS - 1)}…` : said
}

const knownSegments = (thread: ChatThread | null): Map<string, ChainSegment> =>
  new Map(
    [...(thread?.past ?? []).flat(), ...(thread?.chain ?? [])].flatMap((s) =>
      s.sessionId ? [[s.sessionId, s] as const] : [],
    ),
  )

interface Candidate {
  readonly sessionId: string
  readonly path: string
  readonly mtimeMs: number
}

async function candidates(protocol: string, home: string): Promise<readonly Candidate[]> {
  if (protocol === "claude") return (await listSessionFilesForWorktree(home)).slice(0, LIST_MAX)
  const history = protocolEntry(protocol as VendorId).history
  const ids = await history.listSessionIdsForWorktree(home).catch(() => [] as readonly string[])
  const found: Candidate[] = []
  for (const sessionId of ids.slice(-LIST_MAX)) {
    const path = await history.transcriptPath(sessionId, home).catch(() => null)
    const info = path ? await stat(path).catch(() => null) : null
    if (path && info) found.push({ sessionId, path, mtimeMs: info.mtimeMs })
  }
  return found
}

export type MagpieModelOf = (sessionId: string, recorded: string | undefined) => Promise<string | null>

function openElsewhere(bot: BotRecord, task: string): ReadonlySet<string> {
  const main = getBot(bot.id)
  const seats = main ? [main.taskId, ...botChats(main).map((chat) => chat.taskId)] : []
  return new Set(
    seats.flatMap((id) =>
      id && id !== task
        ? (readTabsSnapshot(id)?.tabs ?? []).flatMap((tab) =>
            tab.kind === "engine" && tab.sessionId ? [tab.sessionId] : [],
          )
        : [],
    ),
  )
}

export async function pastSessions(
  bot: BotRecord,
  task: string,
  tab: string,
  magpieModel: MagpieModelOf,
): Promise<PastSession[]> {
  const home = botHome(bot.id)
  const homes = [home, await realpath(home).catch(() => home)]
  const thread = readThread(bot.id, threadKey(task, tab))
  const known = knownSegments(thread)
  const row = readTabsSnapshot(task)?.tabs.find((t) => t.id === tab)
  const current = row?.kind === "engine" ? row.sessionId : undefined
  const elsewhere = openElsewhere(bot, task)
  const magpie = magpieSessions(bot)
  const protocols = [...new Set([...headlessEngineIds(), MAGPIE_ENGINE].map((e) => sessionProtocol(e as VendorId)))]
  const found: PastSession[] = []
  for (const protocol of protocols) {
    for (const { sessionId, path, mtimeMs } of await candidates(protocol, home)) {
      if (elsewhere.has(sessionId)) continue
      if (protocol === "claude" && !(await claudeOwned(path, sessionId, homes))) continue
      const seen = known.get(sessionId)
      let engine = seen?.engine ?? protocol
      let blocked: SessionBlock | undefined
      if (protocol === "claude" && !seen) {
        if (!magpie.known) blocked = "ambiguous"
        else engine = magpie.ids.has(sessionId) ? MAGPIE_ENGINE : "claude"
      }
      const segment: ChainSegment = { engine, protocol, sessionId, at: mtimeMs }
      if (!blocked && !resumable(bot, segment)) blocked = "unsupported"
      const model = !blocked && engine === MAGPIE_ENGINE ? await magpieModel(sessionId, seen?.model) : undefined
      if (model === null) blocked = "model"
      found.push({
        sessionId,
        engine,
        at: mtimeMs,
        said: await lastSaid(protocol, sessionId),
        current: sessionId === current,
        ...(model ? { model } : {}),
        ...(blocked ? { blocked } : {}),
      })
    }
  }
  return found.sort((a, b) => b.at - a.at).slice(0, LIST_MAX)
}

export function resumePlan(pick: { engine: string; sessionId: string; model?: string }) {
  const segment: ChainSegment = {
    engine: pick.engine,
    protocol: sessionProtocol(pick.engine as VendorId),
    sessionId: pick.sessionId,
    ...(pick.model ? { model: pick.model } : {}),
    at: Date.now(),
  }
  return (thread: ChatThread) => ({
    thread: resumedThread(thread, { ...segment, sessionId: pick.sessionId }),
    resume: segment,
  })
}
