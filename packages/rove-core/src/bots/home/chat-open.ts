import { randomUUID } from "node:crypto"
import { BOT_CHAT_CONNECTOR } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import { type DaemonRpc, taskRows } from "../../client/daemon-session.ts"
import { sessionProtocol } from "../../engine/core/engine-presets.ts"
import { headlessModePath, keepMode, keptMode } from "../../engine/headless/kept-mode.ts"
import { taskArchivedError } from "../../lib/pure/api-error.ts"
import { readTabsSnapshot } from "../../tabs/tab-snapshot.ts"
import type { VendorId } from "../../types/vendor.ts"
import { type ChainSegment, syncThread, threadKey, updateThread } from "../chat-chain.ts"
import { botCommand, botEngine, ensureBotSession } from "../session.ts"
import { type BotRecord, botHome } from "../store.ts"
import { type BotPins, editChats } from "./chats.ts"
import { segmentEnd } from "./running-engine.ts"
import { botTab } from "./unfinished.ts"

const TAB = "tab-1"

async function mainSegments(bot: BotRecord, taskId: string): Promise<ChainSegment[]> {
  const tabId = botTab(taskId)
  const row = readTabsSnapshot(taskId)?.tabs.find((tab) => tab.id === tabId)
  const engine = botEngine(bot)
  const { chain } = syncThread(bot.id, threadKey(taskId, tabId), {
    engine,
    protocol: sessionProtocol(engine as VendorId),
    sessionId: (row?.kind === "engine" && row.sessionId) || null,
  })
  const end = await segmentEnd(chain.at(-1), botHome(bot.id))
  return chain.map((segment, i) => (i === chain.length - 1 && end ? { ...segment, to: end } : segment))
}

export async function openBotChat(
  client: Pick<DaemonRpc, "request">,
  bot: BotRecord,
  opts: { readonly title: string; readonly pins?: BotPins; readonly bring?: boolean },
): Promise<string> {
  const main = await ensureBotSession(client, bot)
  if ((await taskRows(client, ["id", "archived"])).some((row) => row.id === main && row.archived))
    throw taskArchivedError(main)
  const engine = opts.pins?.engine ?? botEngine(bot)
  const own = engine === botEngine(bot)
  const model = opts.pins?.model || (own ? bot.model : undefined)
  const effort = opts.pins?.effort || (own ? bot.effort : undefined)
  const protocol = sessionProtocol(engine as VendorId)
  const from = opts.bring ? await mainSegments(bot, main) : []
  const mode = keptMode(headlessModePath(main, botTab(main)))
  const { taskId } = await client.request<{ taskId: string }>("task.spawn", {
    parentTaskId: main,
    worktree: false,
    title: opts.title,
    command: botCommand(engine),
    vendor: protocol,
    model: model ?? "",
    effort: effort ?? "",
  })
  try {
    if (mode) keepMode(headlessModePath(taskId, TAB), mode === "unreadable" ? "default" : mode)
    editChats(bot.id, (chats) => [
      ...chats,
      { taskId, engine, ...(model ? { model } : {}), ...(effort ? { effort } : {}) },
    ])
    if (from.some((segment) => segment.sessionId))
      updateThread(bot.id, threadKey(taskId, TAB), () => ({
        chain: [{ engine, protocol, sessionId: null, ...(model ? { model } : {}), at: Date.now() }],
        past: [],
        pending: { id: randomUUID(), from: botEngine(bot), covers: [], resumed: false, source: from },
      }))
    await client.request("task.connector", { taskId, connector: BOT_CHAT_CONNECTOR })
  } catch (err) {
    editChats(bot.id, (chats) => chats.filter((chat) => chat.taskId !== taskId))
    await client.request("task.delete", { taskId }).catch(() => {})
    throw err
  }
  return taskId
}
