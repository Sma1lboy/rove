import { openBotChat } from "@sma1lboy/rove-core/bots/home/chat-open.ts"
import { botOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { botEngine } from "@sma1lboy/rove-core/bots/session.ts"
import { getBot } from "@sma1lboy/rove-core/bots/store.ts"
import { PLACEHOLDER_TASK_TITLE, sanitizeTaskTitle } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "../../verbs/types.ts"
import { daemonOf } from "../handler-helpers.ts"
import { assertBotEffort, botDeps, validateBotEngine } from "./handlers-bots.ts"

const TITLE_MAX = 48

export function chatTitle(text: string): string {
  const line = sanitizeTaskTitle(text.split("\n").find((row) => row.trim()) ?? "")
  const chars = [...line]
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX).join("").trimEnd()}…` : line
}

async function botChat(ctx: VerbContext): Promise<unknown> {
  const { args } = ctx
  const self = await botDeps.self(ctx)
  const mine = botOfTask(self?.taskId)
  const id = args.str("id") ?? mine?.id
  if (!id) throw new ApiError("pass --id BOT (`bots` lists them)", "MISSING_FLAG", helpStep("bot-chat"))
  if (mine && mine.id !== id)
    throw new ApiError(`a bot opens only its own conversations; "${id}" is not you`, "BOT_CHAT_REFUSED", {
      hint: "drop --id to open one of yours; to reach another bot use `send --task-id <its task id>`",
    })
  const bot = getBot(id)
  if (!bot) throw new ApiError(`no bot "${id}"`, "BAD_BOT", { nextCommandArgs: ["api", "bots"] })
  if (bot.paused) throw new ApiError(`bot "${id}" is paused`, "BAD_BOT")
  const prompt = args.promptText()
  if (!prompt?.trim())
    throw new ApiError("pass its first message with --prompt or --prompt-file", "MISSING_FLAG", helpStep("bot-chat"))
  const engine = args.str("engine")
  if (engine && engine !== botEngine(bot)) await validateBotEngine(engine)
  const effort = args.str("effort")?.trim() || undefined
  if (effort) assertBotEffort(engine ?? botEngine(bot), effort)
  const taskId = await openBotChat(daemonOf(ctx), bot, {
    title: sanitizeTaskTitle(args.str("title") ?? "") || chatTitle(prompt) || PLACEHOLDER_TASK_TITLE,
    pins: { engine, model: args.str("model")?.trim(), effort },
    bring: args.bool("bring") === true,
  })
  const made = { ok: true, bot: id, taskId, link: `rove://session/${taskId}` }
  try {
    await botDeps.send(ctx, taskId, prompt, mine !== undefined)
    return { ...made, sent: true }
  } catch (err) {
    return { ...made, sent: false, sendError: err instanceof Error ? err.message : String(err) }
  }
}

export const BOT_CHAT_VERBS: readonly VerbSpec[] = [
  {
    name: "bot-chat",
    brief: "Open another conversation with a bot and send its first message.",
    group: "create",
    summary:
      "Open another conversation with a bot, beside its main chat, and send its first message. It is the same bot: the same home, SOUL.md, MEMORY.md, connectors and permission mode, with its own messages, title, engine and model; it runs at the same time as the main chat and lists under the bot. Afterwards it is a session like any other: `send`, `read-output`, `update --title`, `archive` and `delete` take its taskId. Check-ins, reminders, connectors and routines stay with the main chat. From a bot's own session --id defaults to that bot and may name no other (BOT_CHAT_REFUSED). Returns { bot, taskId, link, sent }; `sent: false` with `sendError` means the conversation exists but the message did not go out, so `send` it again.",
    flags: [
      {
        name: "id",
        type: "string",
        placeholder: "BOT",
        description: "The bot's id from `bots`. Default inside a bot's own session: that bot.",
      },
      { name: "prompt", type: "string", placeholder: "TEXT", description: "Its first message." },
      {
        name: "prompt-file",
        type: "string",
        file: "sent",
        placeholder: "PATH",
        description: "Read the first message from a file, or `-` for stdin.",
      },
      {
        name: "title",
        type: "string",
        placeholder: "TEXT",
        description: "Its topic, shown in the sidebar. Default: the first line of the message.",
      },
      {
        name: "bring",
        type: "bool",
        description: "Hand it the main points of the bot's main chat with the first message. Default: it starts empty.",
      },
      {
        name: "engine",
        type: "string",
        placeholder: "ENGINE",
        description: "Run this conversation on another engine. Default: the bot's.",
      },
      { name: "model", type: "string", placeholder: "MODEL", description: "Its model. Default: the bot's." },
      { name: "effort", type: "string", placeholder: "LEVEL", description: "Its effort. Default: the bot's." },
    ],
    handler: botChat,
  },
]
