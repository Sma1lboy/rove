import { stat } from "node:fs/promises"
import type { DaemonRpc } from "../../client/daemon-session.ts"
import { sessionProtocol } from "../../engine/core/engine-presets.ts"
import { protocolEntry } from "../../engine/core/registry.ts"
import { headlessLivePath, readHeadlessLive } from "../../engine/headless/live.ts"
import { patchSeededTab, readTabsSnapshot } from "../../tabs/tab-snapshot.ts"
import type { VendorId } from "../../types/vendor.ts"
import { type ChainPos, type ChainSegment, switchedThread, syncThread, threadKey, updateThread } from "../chat-chain.ts"
import { botEngine, ensureBotSession } from "../session.ts"
import { type BotRecord, botHome, listBots } from "../store.ts"
import { botChats, setBotPins } from "./chats.ts"

const TAB = "tab-1"

export async function segmentEnd(segment: ChainSegment | undefined, home: string): Promise<ChainPos | null> {
  if (!segment?.sessionId) return null
  const path = await protocolEntry(segment.protocol as VendorId)
    .history.transcriptPath(segment.sessionId, home)
    .catch(() => null)
  const size = path ? (await stat(path).catch(() => null))?.size : undefined
  return size === undefined ? null : { id: size, line: size }
}

export async function alignBot(client: Pick<DaemonRpc, "request">, bot: BotRecord | null): Promise<BotRecord | null> {
  const live = bot?.taskId ? readHeadlessLive(headlessLivePath(bot.taskId, TAB)) : null
  if (!bot?.taskId || !live?.sessionId) return bot
  const [from, engine] = [botEngine(bot), botEngine(live)]
  if (engine === from) return bot
  const { sessionId } = live
  const row = readTabsSnapshot(bot.taskId)?.tabs.find((tab) => tab.id === TAB)
  const key = threadKey(bot.taskId, TAB)
  const thread = syncThread(bot.id, key, {
    engine: from,
    protocol: sessionProtocol(from),
    sessionId: (row?.kind === "engine" && row.sessionId) || null,
  })
  const target = { engine, protocol: sessionProtocol(engine) }
  const next = switchedThread(
    thread,
    await segmentEnd(thread.chain.at(-1), botHome(bot.id)),
    target,
    () => false,
  ).thread
  const chain = next.chain.map((segment, i) => (i === next.chain.length - 1 ? { ...segment, sessionId } : segment))
  const moved = setBotPins(bot, { engine, model: null })
  await ensureBotSession(client, moved)
  updateThread(bot.id, key, () => ({ ...next, chain }))
  await patchSeededTab(client, bot.taskId, TAB, { sessionId, spawned: true }, ["vendor", "engineCommand"])
  return moved
}

export async function alignBots(client: Pick<DaemonRpc, "request">): Promise<void> {
  for (const bot of listBots()) for (const seat of [bot, ...botChats(bot)]) await alignBot(client, seat)
}
