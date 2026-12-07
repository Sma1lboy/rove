import { DEFAULT_BOT_ENGINE, ensureBotSession } from "@sma1lboy/rove-core/bots/session.ts"
import { ROVE_BOT, botHome, createBot, getBot, listBots, roveBotPrompt } from "@sma1lboy/rove-core/bots/store.ts"
import { findClaudeBinary } from "@sma1lboy/rove-core/engine/claude-code-local/binary.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/registry.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { daemonOf } from "./handler-helpers.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "./types.ts"

export const BOT_WAKE = "[wake] "
const WAKE =
  "You were just created. Greet me in one short sentence. Then ask me, with your tool for asking me a question (AskUserQuestion or request_user_input), what I most want your help with: four choices that fit a personal agent on a developer's machine. Write my answer into SOUL.md under a heading “What I am for”, then say in one line what you will do for me."
const WAKE_ROVE =
  "You were just created. Greet me in one short sentence, then name three things I can ask you right now."

export const botDeps = {
  claude: (): Promise<string> => findClaudeBinary(),
  async send(ctx: VerbContext, taskId: string, prompt: string): Promise<void> {
    const { runVerb } = await import("./invoke.ts")
    await runVerb(
      "send",
      { argv: ["--task-id", taskId, "--plain", "--prompt", prompt] },
      { client: ctx.client, runtime: ctx.runtime, caller: ctx.caller },
    )
  },
}

async function botCreate(ctx: VerbContext): Promise<unknown> {
  const { args } = ctx
  const rove = args.str("template") === ROVE_BOT
  const name = args.str("name")
  if (!rove && !name)
    throw new ApiError("pass --name NAME (or --template rove)", "MISSING_FLAG", helpStep("bot-create"))
  const engine = args.str("engine") ?? DEFAULT_BOT_ENGINE
  if (!engineEntry(engine).headless)
    throw new ApiError(`${engine} cannot run a bot: it has no headless mode`, "BAD_BOT")
  if (engine === "claude")
    await botDeps.claude().catch(() => {
      throw new ApiError(
        "Claude Code is not installed on this machine. Install it, or pass --engine.",
        "ENGINE_NOT_INSTALLED",
      )
    })
  const base = { engine, cli: ROVE_PRODUCT_NAME }
  const old = rove ? getBot(ROVE_BOT) : null
  let bot = old
  try {
    bot ??= rove
      ? createBot({ ...base, name: "Rove", id: ROVE_BOT, prompt: roveBotPrompt(ROVE_PRODUCT_NAME) })
      : createBot({ ...base, name: name as string, id: args.str("id"), prompt: args.str("prompt") })
  } catch (err) {
    throw new ApiError(err instanceof Error ? err.message : String(err), "BAD_BOT")
  }
  const taskId = await ensureBotSession(daemonOf(ctx), bot)
  const hello =
    args.bool("no-hello") || old ? undefined : (args.str("hello") ?? `${BOT_WAKE}${rove ? WAKE_ROVE : WAKE}`)
  let greeted = false
  let greetError: string | undefined
  if (hello)
    await botDeps.send(ctx, taskId, hello).then(
      () => {
        greeted = true
      },
      (err) => {
        greetError = err instanceof Error ? err.message : String(err)
      },
    )
  return { ok: true, bot, home: botHome(bot.id), taskId, created: !old, greeted, ...(greetError ? { greetError } : {}) }
}

export const BOT_VERBS: readonly VerbSpec[] = [
  {
    name: "bot-create",
    group: "create",
    summary:
      "Make a bot (a standing personal agent with a home under ~/.rove/bots/<id>/), open its pinned session and send it its first message, so it greets the owner without a separate `send`. Returns { bot, home, taskId, created, greeted }; talk to it afterwards with `send --task-id <taskId>`. `greeted: false` with `greetError` means the bot and its session exist but the first message did not go out. BAD_BOT: empty name, bad id, or an id that is taken. ENGINE_NOT_INSTALLED: the default headless engine needs Claude Code.",
    flags: [
      {
        name: "name",
        type: "string",
        placeholder: "NAME",
        description: "What the owner reads, any language. Required unless --template.",
      },
      {
        name: "id",
        type: "string",
        placeholder: "ID",
        description: "Lowercase letters, digits, - and _, at most 32. Default: made from NAME.",
      },
      {
        name: "engine",
        type: "string",
        placeholder: "ENGINE",
        description: "Engine id from `engine-list` that can run headless (claude, codex). Default: claude.",
      },
      {
        name: "prompt",
        type: "string",
        placeholder: "TEXT",
        description: "What the bot is for; written into its SOUL.md.",
      },
      {
        name: "template",
        type: "enum",
        values: [ROVE_BOT],
        placeholder: ROVE_BOT,
        description:
          "`rove`: the ready-made bot for Rove itself. If it already exists, returns its session and sends nothing (`created: false`).",
      },
      {
        name: "hello",
        type: "string",
        placeholder: "TEXT",
        description:
          "The first message, in place of the default one that has the bot greet the owner and ask what it is for.",
      },
      { name: "no-hello", type: "bool", description: "Send no first message: the bot waits for your `send`." },
    ],
    handler: botCreate,
  },
  {
    name: "bots",
    group: "read",
    offline: true,
    summary: "List the bots on this machine. Returns { bots: [{ id, name, taskId?, engine?, paused?, home }] }.",
    flags: [],
    handler: async () => ({ bots: listBots().map((bot) => ({ ...bot, home: botHome(bot.id) })) }),
  },
]
