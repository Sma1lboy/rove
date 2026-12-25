import { describeBot } from "@sma1lboy/rove-core/bots/home/describe.ts"
import { DESCRIPTION_MAX, descriptionLength, oneLine } from "@sma1lboy/rove-core/bots/home/description.ts"
import { botEngine, setBotEffort } from "@sma1lboy/rove-core/bots/session.ts"
import { botHome, listBots, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { MAGPIE_ENGINE, magpieStatus } from "@sma1lboy/rove-core/engine/core/magpie-bot.ts"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { headlessLivePath, readHeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { invalidateBotsCache } from "../../feeds/bot-cache.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { optText, tabId, taskId, text } from "../args.ts"
import { optEffort } from "../tasks/tasks-shared.ts"
import type { Args, OpTable } from "../types.ts"
import { checkBotEffort, restartKeepingConversation } from "./bot-engine-restart.ts"
import { freshBot, isBusy, moveBotEngine } from "./bot-engine-switch.ts"
import { type MagpieModelOf, pastSessions, resumePlan } from "./bot-sessions.ts"

export const sessionDeps = { magpie: magpieStatus }

function botOfTask(args: Args) {
  const id = taskId(args)
  const bot = listBots().find((row) => row.taskId === id)
  if (!bot) throw new BridgeError("NOT_FOUND", `task ${id} is not a bot's session`)
  return freshBot(bot.id)
}

const WHY = {
  model: "Its Magpie model is unknown or no longer offered, so it won't resume on a different one.",
  ambiguous: "Rove can't tell whether this conversation ran on Claude or on Magpie, so it won't resume it.",
  unsupported: "This engine can't resume a conversation.",
} as const

function magpieModelOf(home: string): MagpieModelOf {
  let status: ReturnType<typeof sessionDeps.magpie> | null = null
  return async (sessionId, recorded) => {
    status ??= sessionDeps.magpie()
    const now = await status
    if (!now.ready) return null
    const offered = (id: string | null | undefined): id is string => !!id && now.models.some((m) => m.id === id)
    if (recorded) return offered(recorded) ? recorded : null
    const used = await protocolEntry("claude")
      .history.readSessionModel?.(sessionId, home)
      .catch(() => null)
    return offered(used) ? used : null
  }
}

export const sessionOps: OpTable = {
  "bots.describe": {
    kind: "write",
    destructive: false,
    wraps:
      "updateBot: the owner's one-line description of the bot whose session is the task (at most 60 characters). It stays until the owner changes it; empty text hands the line back to the bot, and the reply carries the automatic one",
    async run(args) {
      const bot = botOfTask(args)
      const line = oneLine(optText(args, "text", 1000) ?? "")
      if (descriptionLength(line) > DESCRIPTION_MAX)
        throw new BridgeError("BAD_ARGS", `the description is longer than ${DESCRIPTION_MAX} characters`)
      const next = updateBot(bot.id, { describe: line ? { description: line, descriptionSource: "manual" } : null })
      invalidateBotsCache()
      return describeBot(next)
    },
  },

  "bots.setEffort": {
    kind: "write",
    destructive: false,
    wraps:
      "setBotEffort: keep the bot's reasoning effort for every later start (no effort = the engine's default) and apply it now when it can be: an engine that takes it per turn uses it from the next turn, another one is restarted into the same conversation while idle. `applied: next-start` means the bot was working or not running, so nothing was interrupted",
    async run(args, { api }) {
      const task = taskId(args)
      const tab = typeof args.tabId === "string" ? tabId(args) : "tab-1"
      const bot = botOfTask(args)
      const effort = optEffort(args) ?? null
      checkBotEffort(botEngine(bot), effort ?? undefined)
      const { live } = await setBotEffort({ request: api.rpc.bind(api) }, bot, effort, tab)
      invalidateBotsCache()
      if (live) return { effort, applied: "now" }
      const idle = !isBusy(readHeadlessLive(headlessLivePath(task, tab)))
      const restarted = idle && (await restartKeepingConversation(api, task, tab))
      return { effort, applied: restarted ? "now" : "next-start" }
    },
  },

  "bots.sessions": {
    kind: "read",
    destructive: false,
    wraps:
      "the native conversations in the home of the bot whose session is the task, newest first: engine, last time, last line, whether it is the current one, and `blocked` (model: its Magpie model is unknown or no longer offered; ambiguous between Claude and Magpie; unsupported) when it can't be resumed. Reads only each transcript's head and tail",
    async run(args) {
      const bot = botOfTask(args)
      const tab = typeof args.tabId === "string" ? tabId(args) : "tab-1"
      const sessions = await pastSessions(bot, taskId(args), tab, magpieModelOf(botHome(bot.id)))
      return { sessions: sessions.map((s) => (s.blocked ? { ...s, why: WHY[s.blocked] } : s)) }
    },
  },

  "bots.resumeSession": {
    kind: "write",
    destructive: false,
    wraps:
      "moveBotEngine: resume one of bots.sessions on the engine it ran on, natively. The chat being left is kept to come back to; nothing from it is handed to the resumed one. Refused while the bot works (BUSY), for a conversation bots.sessions marks blocked, or when the engine opens a different conversation instead (SWITCH_FAILED, the previous one restored)",
    async run(args, { api }) {
      const task = taskId(args)
      const tab = typeof args.tabId === "string" ? tabId(args) : "tab-1"
      const sessionId = text(args, "sessionId", 200)
      const bot = botOfTask(args)
      const pick = (await pastSessions(bot, task, tab, magpieModelOf(botHome(bot.id)))).find(
        (s) => s.sessionId === sessionId,
      )
      if (!pick) throw new BridgeError("NOT_FOUND", "That conversation isn't one of this bot's.")
      if (pick.blocked) throw new BridgeError("BAD_ARGS", WHY[pick.blocked])
      if (pick.current && botEngine(bot) === pick.engine) return { resumed: true }
      const model = pick.engine === MAGPIE_ENGINE ? (pick.model ?? null) : null
      return moveBotEngine(api, task, tab, bot, { engine: pick.engine, model, plan: resumePlan(pick) })
    },
  },
}
