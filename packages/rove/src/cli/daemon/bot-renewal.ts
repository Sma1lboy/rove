import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { type BotRestart, botRestartDue, restartBot } from "@sma1lboy/rove-api/cli/api/runtime/bot-restart.ts"
import { botChats, botOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { botTab } from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import { type BotRecord, getBot, listBots } from "@sma1lboy/rove-core/bots/store.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { logDaemonError, logDaemonInfo } from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"

const LOOK_MS = 15_000
const HOLDING_MS = 5 * 60_000

type Hosted = BotRecord & { readonly taskId: string }

const hosted = (id: string): Hosted | null => {
  const bot = getBot(id)
  return bot?.taskId ? (bot as Hosted) : (botOfTask(id) ?? null)
}

export async function renewBots(
  restart: (bot: Hosted, tabId: string) => Promise<BotRestart>,
  waiting: Map<string, number>,
  now = Date.now(),
): Promise<void> {
  for (const [id, from] of [...waiting]) {
    if (from > now) continue
    const bot = hosted(id)
    const tabId = bot ? botTab(bot.taskId) : ""
    const due = bot ? await botRestartDue(bot.taskId, tabId) : "current"
    if (due === "busy") continue
    if (!bot || due === "current") {
      waiting.delete(id)
      continue
    }
    try {
      const did = await restart(bot, tabId)
      if (did === "holding") waiting.set(id, now + HOLDING_MS)
      else if (did !== "busy") waiting.delete(id)
      if (did === "restarted") logDaemonInfo("bot-renewal", `${id} runs this version now, in the same conversation`)
    } catch (err) {
      waiting.delete(id)
      logDaemonError("bot-renewal", new Error(`${id} was not moved to this version: ${errorMessage(err)}`))
    }
  }
}

export function keepBotsCurrent(socketPath: string): () => void {
  const waiting = new Map(
    listBots().flatMap((bot) => [bot.id, ...botChats(bot).map((chat) => chat.taskId)].map((id) => [id, 0] as const)),
  )
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const round = async (): Promise<void> => {
    const client = new RoveDaemonClient(socketPath)
    try {
      await renewBots((bot, tabId) => restartBot(client, defaultApiRuntime, bot, tabId), waiting)
    } catch (err) {
      logDaemonError("bot-renewal", err)
    } finally {
      client.close()
    }
    if (stopped || waiting.size === 0) return
    timer = setTimeout(() => void round(), LOOK_MS)
    timer.unref()
  }
  void round()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
