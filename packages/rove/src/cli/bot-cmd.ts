import { parseArgs } from "node:util"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import {
  BOT_CONNECTOR,
  type BotRecord,
  botHome,
  createBot,
  getBot,
  listBots,
  updateBot,
} from "@sma1lboy/rove-core/bots/store.ts"
import { type DaemonRpc, openDaemonSession } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { CLAUDE_SDK_ENGINE, CLAUDE_SDK_SUBCOMMAND } from "@sma1lboy/rove-core/engine/claude-code-local/sdk-live.ts"
import { engineProtocolKey } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { engineCommandKey, engineNameKey } from "@sma1lboy/rove-core/engine/interactive-command.ts"
import { hasHelpFlag } from "@sma1lboy/rove-core/lib/argv.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { getCustomEngineIds } from "@sma1lboy/rove-core/state/repos.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"

const CLI = `${ROVE_PRODUCT_NAME} bot`

const USAGE = `Usage:
  ${CLI} create NAME [--id ID] [--engine ENGINE] [--json]
  ${CLI} list [--json]
  ${CLI} show ID [--json]
  ${CLI} open ID [--json]             make sure the bot has its pinned session; prints the task id
  ${CLI} pause ID | resume ID

A bot is a standing personal agent: a home directory under ~/.rove/bots/<id>/ with SOUL.md (who it
is), MEMORY.md (what it has learned) and AGENTS.md (how it works), plus one pinned session there.
Talk to it with \`${ROVE_PRODUCT_NAME} api send --task-id <its task id>\`. NAME is what you read (any
language); ID is lowercase ASCII, made from NAME when not given.`

class UsageError extends Error {}

const quoted = (word: string): string => (/\s/.test(word) ? JSON.stringify(word) : word)

function ensureSdkEngine(): void {
  patchStateFile({
    customEngineIds: [...new Set([...getCustomEngineIds(), CLAUDE_SDK_ENGINE])],
    [engineCommandKey(CLAUDE_SDK_ENGINE)]: [...roveCliInvocation({ sameInstall: true }), CLAUDE_SDK_SUBCOMMAND]
      .map(quoted)
      .join(" "),
    [engineProtocolKey(CLAUDE_SDK_ENGINE)]: "claude",
    [engineNameKey(CLAUDE_SDK_ENGINE)]: "Claude (headless)",
  })
}

export async function ensureBotSession(client: DaemonRpc, bot: BotRecord): Promise<string> {
  if (bot.engine === CLAUDE_SDK_ENGINE) ensureSdkEngine()
  if (bot.taskId) {
    const { tasks } = await client.request<{ tasks: { id: string; deletion?: { phase?: string } }[] }>("task.list")
    if (tasks.some((t) => t.id === bot.taskId && t.deletion?.phase !== "queued" && t.deletion?.phase !== "running"))
      return bot.taskId
  }
  const { taskId } = await client.request<{ taskId: string }>("task.openDir", {
    dir: botHome(bot.id),
    title: bot.name,
    ...(bot.engine ? { vendor: bot.engine } : {}),
  })
  await client.request("task.pin", { taskId, pinned: true })
  await client.request("task.connector", { taskId, connector: BOT_CONNECTOR })
  updateBot(bot.id, { taskId })
  return taskId
}

function need(id: string | undefined): BotRecord {
  if (!id) throw new UsageError("which bot? give its ID")
  const bot = getBot(id)
  if (!bot) throw new Error(`no bot "${id}" (see \`${CLI} list\`)`)
  return bot
}

function line(bot: BotRecord): string {
  return [bot.id, bot.name, bot.paused ? "paused" : "active", bot.taskId ?? "no session"].join("  ")
}

function print(json: boolean | undefined, value: unknown, text: string): void {
  console.log(json ? JSON.stringify(value) : text)
}

export async function runBotSubcommand(argv: readonly string[]): Promise<void> {
  const [verb, ...rest] = argv
  try {
    if (!verb || verb === "--help" || verb === "-h" || verb === "help" || hasHelpFlag(rest)) {
      console.log(USAGE)
      return
    }
    if (!SUBCOMMAND_VERBS.bot.includes(verb)) throw new UsageError(`unknown verb: ${verb}`)
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { id: { type: "string" }, engine: { type: "string" }, json: { type: "boolean" } },
    })
    const [arg] = positionals
    if (verb === "create") {
      if (!arg) throw new UsageError("create needs a NAME")
      const bot = createBot({
        name: arg,
        ...(values.id ? { id: values.id } : {}),
        engine: values.engine ?? CLAUDE_SDK_ENGINE,
        cli: ROVE_PRODUCT_NAME,
      })
      print(values.json, { bot, home: botHome(bot.id) }, `Created ${bot.id} in ${botHome(bot.id)}`)
      return
    }
    if (verb === "list") {
      const bots = listBots()
      print(values.json, { bots }, bots.length ? bots.map(line).join("\n") : `No bots. Make one: ${CLI} create NAME`)
      return
    }
    const bot = need(arg)
    if (verb === "show") {
      print(values.json, { bot, home: botHome(bot.id) }, `${line(bot)}\n${botHome(bot.id)}`)
      return
    }
    if (verb === "open") {
      const session = await openDaemonSession()
      try {
        const taskId = await ensureBotSession(session.client, bot)
        print(values.json, { taskId }, taskId)
      } finally {
        session.close()
      }
      return
    }
    const next = updateBot(bot.id, { paused: verb === "pause" })
    print(values.json, { bot: next }, line(next))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const code = (err as { code?: string }).code
    process.stderr.write(`${CLI}: ${message}\n`)
    if (err instanceof UsageError || code?.startsWith("ERR_PARSE_ARGS")) {
      process.stderr.write(`\n${USAGE}\n`)
      process.exit(2)
    }
    process.exit(1)
  }
}
