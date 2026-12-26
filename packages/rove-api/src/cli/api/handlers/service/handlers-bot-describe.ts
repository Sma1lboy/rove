import { botOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { describeBot } from "@sma1lboy/rove-core/bots/home/describe.ts"
import { DESCRIPTION_MAX, descriptionLength, oneLine } from "@sma1lboy/rove-core/bots/home/description.ts"
import { getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "../../verbs/types.ts"
import { botDeps } from "./handlers-bots.ts"

const HELP = helpStep("bot-describe")

async function botDescribe(ctx: VerbContext): Promise<unknown> {
  const self = await botDeps.self(ctx)
  const mine = botOfTask(self?.taskId)
  const id = ctx.args.str("id") ?? mine?.id
  if (!id) throw new ApiError("pass --id BOT (`bots` lists them)", "MISSING_FLAG", HELP)
  if (mine && mine.id !== id)
    throw new ApiError(`a bot describes only itself; "${id}" is not you`, "BOT_DESCRIBE_REFUSED", {
      hint: "drop --id to describe yourself; another bot's line is the owner's to change",
    })
  const bot = getBot(id)
  if (!bot) throw new ApiError(`no bot "${id}"`, "BAD_BOT", { nextCommandArgs: ["api", "bots"] })
  const text = ctx.args.str("text")
  const clear = ctx.args.bool("clear") === true
  if (clear === (text !== undefined)) throw new ApiError("pass --text TEXT or --clear", "MISSING_FLAG", HELP)
  const auto = mine !== undefined && !ctx.args.bool("owner")
  if (clear && auto)
    throw new ApiError("a bot does not clear its own line", "BOT_DESCRIBE_REFUSED", {
      hint: "write the new line with --text; add --owner only when the owner asked for it to be cleared",
    })
  if (clear) {
    const next = updateBot(id, { describe: null })
    return { ok: true, bot: { ...next, ...describeBot(next) } }
  }
  const description = oneLine(text ?? "")
  const length = descriptionLength(description)
  if (length === 0 || length > DESCRIPTION_MAX)
    throw new ApiError(
      `the description is ${length} characters; write one line of 1 to ${DESCRIPTION_MAX}`,
      "BAD_DESCRIPTION",
      HELP,
    )
  const next = updateBot(id, { describe: { description, descriptionSource: auto ? "auto" : "manual" } })
  const kept = auto && next.descriptionSource === "manual"
  return { ok: true, bot: next, ...(kept ? { kept: true } : {}) }
}

export const BOT_DESCRIBE_VERBS: readonly VerbSpec[] = [
  {
    name: "bot-describe",
    brief: "Write a bot's one-line description.",
    group: "edit",
    summary: `Write the one line that says what a bot does or is busy with, shown beside its name in \`bots\`, \`rove bot list\`, the terminal app and the web. From a bot's own session --id defaults to that bot, may name no other, and the line counts as automatic: it never replaces one the owner wrote, and the reply then says \`kept: true\`. From anywhere else, or with --owner, the line is the owner's (\`descriptionSource: "manual"\`) and no automatic update replaces it. --clear hands it back: the bot's line is then the first sentence of what its SOUL.md says it is for, until the bot writes one. One plain line of at most ${DESCRIPTION_MAX} characters; every client that shows the bot shows it, so no keys, accounts or private details. Returns { bot, kept? }. BAD_DESCRIPTION: empty or too long. BAD_BOT: unknown id. BOT_DESCRIBE_REFUSED: a bot naming another bot, or clearing its line without --owner.`,
    flags: [
      {
        name: "text",
        type: "string",
        placeholder: "TEXT",
        description: `The line, at most ${DESCRIPTION_MAX} characters.`,
      },
      { name: "clear", type: "bool", description: "Drop the written line and go back to the automatic one." },
      {
        name: "id",
        type: "string",
        placeholder: "BOT",
        description: "The bot's id from `bots`. Default inside a bot's own session: that bot.",
      },
      {
        name: "owner",
        type: "bool",
        description: "From a bot's own session: the owner told you what the line should say. It then stays as written.",
      },
    ],
    handler: botDescribe,
  },
]
