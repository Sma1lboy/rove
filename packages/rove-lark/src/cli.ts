import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { getBot } from "@sma1lboy/rove-core/bots/store.ts"
import { connectorHealthIn, connectorHealthText } from "@sma1lboy/rove-core/connectors/health.ts"
import { readConnectorHealth } from "@sma1lboy/rove-core/connectors/read-health.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { connectLark } from "./connect.ts"
import { DEFAULT_TONE, LarkStore } from "./store.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export const LARK_USAGE = [
  `Usage: ${CLI_NAME} lark <connect|disconnect|status|allow|deny|tone|bot>`,
  "",
  "Lark (飞书) is one Rove bot's way in: DM the Lark bot or @ it in a group, and the Rove",
  "bot it is connected to answers in the thread. The daemon must be running.",
  "Lark is reached through lark-cli (npm i -g @larksuite/cli), which keeps the app's credentials.",
  "",
  "Commands:",
  "  connect [--brand feishu|lark] [--bot <id>]  Set up lark-cli's app if there is none (opens",
  "                      the browser), check its bot, and let you (lark-cli's signed-in user)",
  "                      talk to it. --bot connects it to that Rove bot; without it, pick one after",
  "  disconnect          Stop listening; the lark-cli app stays",
  "  status              Whether messages arrive, the Lark bot, the Rove bot that answers, allowed senders and tone",
  "  bot [<id>|off]      Show which Rove bot answers, connect another (ids: `rove api bots`),",
  "                      or `off` to leave Lark with no bot",
  "  allow <open_id>     Let another person talk to the bot (ids: the daemon log's refusals)",
  "  deny <open_id>      Revoke a person added with allow",
  `  tone [text]         How the bot sounds on Lark; no text resets it to "${DEFAULT_TONE}"`,
  "",
].join("\n")

function usageError(message: string): never {
  process.stderr.write(`${CLI_NAME} lark: ${message}\n\n${LARK_USAGE}\n`)
  process.exit(2)
}

function fail(message: string): never {
  process.stderr.write(`${CLI_NAME} lark: ${message}\n`)
  process.exit(1)
}

async function connect(store: LarkStore, argv: readonly string[]): Promise<void> {
  let brand: string | undefined
  let bot: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--bot") {
      bot = argv[++i]
      if (!bot || !getBot(bot)) fail(`no bot "${bot ?? ""}"`)
    } else if (a === "--brand") {
      brand = argv[++i]
      if (brand === undefined) usageError("--brand requires a value (feishu or lark)")
    } else if (a.startsWith("--brand=")) {
      brand = a.slice("--brand=".length)
    } else {
      usageError(`unknown argument "${a}"`)
    }
  }
  if (brand !== undefined && brand !== "feishu" && brand !== "lark") {
    usageError(`--brand must be feishu or lark (got "${brand}")`)
  }
  const say = (line: string) => process.stdout.write(`${line}\n`)
  const out = await connectLark(store, { interactive: true, ...(brand ? { brand } : {}), ...(bot ? { bot } : {}), say })
  if (!out.ok || !out.config) fail(out.ok ? "not connected" : `not connected. Next: ${out.message}`)
  const { config } = out
  say(`Lark connected: bot "${config.botName || config.botOpenId}".`)
  say(
    config.ownerOpenId
      ? `Allowed: you (${config.ownerName ?? config.ownerOpenId}) and ${config.allow.length} more.`
      : `Nobody is allowed yet: ${CLI_NAME} lark allow <open_id>.`,
  )
  say(
    config.bot
      ? `Connected to the bot "${config.bot}": DM the Lark bot or @ it in a group.`
      : `Not connected to a Rove bot yet: pick one in a bot's panel in Rove, or ${CLI_NAME} lark bot <id>.`,
  )
}

async function status(store: LarkStore): Promise<void> {
  const config = store.readConfig()
  if (!config) {
    process.stdout.write(`Lark: not connected. Run ${CLI_NAME} lark connect.\n`)
    return
  }
  const bot = config.bot ? getBot(config.bot) : null
  const { state, fix } = connectorHealthText("lark", connectorHealthIn("lark", await readConnectorHealth()), t)
  process.stdout.write(
    [
      `Lark: ${state}${fix ? `. ${fix}` : ""}`,
      `Bot: "${config.botName || config.botOpenId}", set up ${config.savedAt.slice(0, 10)}`,
      `Allowed: ${[config.ownerName ? `you (${config.ownerName})` : config.ownerOpenId, ...config.allow].filter(Boolean).join(", ") || "nobody"}`,
      `Tone: ${config.tone}`,
      `Answered by: ${bot ? `${bot.name} (${bot.id})` : `no bot. Run ${CLI_NAME} lark bot <id>`}`,
      "",
    ].join("\n"),
  )
}

export async function runLarkCli(argv: readonly string[]): Promise<void> {
  const [verb, ...rest] = argv
  if (!verb || verb === "--help" || verb === "-h" || verb === "help") {
    process.stdout.write(`${LARK_USAGE}\n`)
    return
  }
  if (!SUBCOMMAND_VERBS.lark.includes(verb)) {
    usageError(`unknown verb "${verb}"`)
  }
  const dashDash = rest.indexOf("--")
  const helpIdx = rest.findIndex((a) => a === "--help" || a === "-h")
  if (helpIdx !== -1 && (dashDash === -1 || helpIdx < dashDash)) {
    process.stdout.write(`${LARK_USAGE}\n`)
    return
  }
  const store = new LarkStore()
  if (verb === "connect") return await connect(store, rest)
  if (verb === "status") {
    if (rest.length > 0) usageError(`status takes no arguments (got "${rest[0]}")`)
    return await status(store)
  }
  if (verb === "disconnect") {
    if (rest.length > 0) usageError(`disconnect takes no arguments (got "${rest[0]}")`)
    process.stdout.write(store.clearConfig() ? "Lark disconnected.\n" : "Lark was not connected.\n")
    return
  }
  if (verb === "bot") {
    if (rest.length > 1) usageError("bot takes one id, or off")
    const config = store.readConfig() ?? fail(`not connected. Run ${CLI_NAME} lark connect first.`)
    if (!rest[0]) return await status(store)
    const bot =
      rest[0] === "off" ? null : (getBot(rest[0]) ?? fail(`no bot "${rest[0]}". List them with ${CLI_NAME} api bots`))
    store.writeConfig({ ...config, bot: bot?.id ?? null })
    process.stdout.write(
      bot ? `Lark messages now go to the bot ${bot.name}.\n` : "Lark is no longer connected to a bot.\n",
    )
    return
  }
  if (verb === "tone") {
    const words = dashDash === 0 ? rest.slice(1) : rest
    if (dashDash !== 0 && words[0]?.startsWith("-")) usageError(`unknown flag "${words[0]}"`)
    const config = store.readConfig() ?? fail(`not connected. Run ${CLI_NAME} lark connect first.`)
    const tone = words.join(" ").trim() || DEFAULT_TONE
    store.writeConfig({ ...config, tone })
    process.stdout.write(`Tone: ${tone}\n`)
    return
  }
  if (rest.length > 1) usageError(`${verb} takes one open_id`)
  const id = rest[0]?.trim()
  if (!id) usageError(`${verb} needs an open_id`)
  if (id.startsWith("-")) usageError(`unknown flag "${id}"`)
  const config = store.readConfig() ?? fail(`not connected. Run ${CLI_NAME} lark connect first.`)
  const allow = verb === "allow" ? [...new Set([...config.allow, id])] : config.allow.filter((a) => a !== id)
  store.writeConfig({ ...config, allow })
  process.stdout.write(`Allowed: ${allow.join(", ") || "nobody"}\n`)
}
