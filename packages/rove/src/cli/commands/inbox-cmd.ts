import { randomBytes } from "node:crypto"
import { readFileSync, statSync } from "node:fs"
import { parseArgs } from "node:util"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { listBots } from "@sma1lboy/rove-core/bots/store.ts"
import { openDaemonSession } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { hasHelpFlag, parseStrictInt } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { INBOX_ICONS } from "@sma1lboy/rove-daemon/daemon/contracts/inbox-icons.ts"
import { LOGO_MAX_BYTES, LOGO_MAX_SIDE, LOGO_MIN_SIDE } from "@sma1lboy/rove-daemon/daemon/stores/inbox/inbox-logos.ts"
import { encryptEnvelope } from "@sma1lboy/rove-daemon/daemon/stores/inbox/relay-inbox.ts"

const CLI = `${ROVE_PRODUCT_NAME} inbox`

export const USAGE = `Usage:
  ${CLI} token add --name NAME [--webhook json|github] [--icon ICON | --logo FILE.png] [--id ID] [--agent | --to routine:ID | --bot BOT|self] [--rate 2/s] [--burst 5] [--daily N] [--expires 30d] [--server URL] [--json]
  ${CLI} token list [--json]
  ${CLI} token bind ID|NAME... --bot BOT|self   later messages go to that bot's chat as a turn it handles
  ${CLI} token unbind ID|NAME...                back to notify only
  ${CLI} token issue ID                a new secret, shown once; the old one stops at once
  ${CLI} token edit ID|NAME [--name NAME] [--icon ICON|default | --logo FILE.png]   only the name or icon changes; the token, address, target and history stay. A bot may run it too
  ${CLI} token webhook ID|NAME on [--github] | rotate | off   a private webhook URL (and GitHub secret), shown once
  ${CLI} token revoke ID
  ${CLI} rotate [--server URL]        new address and key; every old address stops working
  ${CLI} send URL --pubkey KEY --token TOKEN [--kind notify|agent] [--text TEXT] [--image FILE]...   (text from stdin without --text)

Webhooks: personal assistants, CI and other apps post events to your Rove through the relay. A
channel's messages are kept for you to read in the Webhooks workspace, or go to its bot (--bot)
or routine (--to). A channel takes an end-to-end encrypted token, a webhook, or both.
--webhook json gives a private URL: whoever holds it can POST application/json to the channel and
nothing else. It is not end-to-end encrypted: the relay sees the request.
--webhook github gives a URL and a secret for a GitHub webhook (Content type application/json).
Every delivery must carry a valid X-Hub-Signature-256 over its body; a ping only answers; a
redelivery with the same X-GitHub-Delivery is taken once.
A webhook never starts an agent on its own: on an --agent channel its messages are only shown;
with --bot they go to that bot's chat and with --to routine:ID they run that routine.
A webhook is answered 202 once its message is stored or handed to the bot or routine. A 503 or
504 can still land later, so a JSON sender that sends again may make a duplicate; only GitHub
deliveries are skipped by delivery id once handed over. token webhook rotate makes a new URL (and secret), off ends
it, and \`${CLI} rotate\` changes every webhook URL too.
A "notify" message is only shown. An "agent" message starts
your default engine on it, marked untrusted, and only for a token made with --agent; any other
token's messages are always shown only. --to makes an agent message start that routine instead.
--bot sends every message into that bot's own chat, as a turn it handles: whoever holds the token
can then make the bot work and spend its engine quota. Run from a bot's own session, add --bot
makes a channel with no secret yet and prints a link the owner presses to get it, once. From a bot's
session, bind --bot self takes existing notify-only channels (or ones on another bot) at once, and unbind
gives back only channels bound to that bot; several at once all change or none do.
NAME is what you read (any language, spaces allowed) and no two channels share one; token edit --name changes it.
ID is the fixed handle revoke takes: a random ch-<hex> unless --id gives one (lowercase letters, digits, - and _).
ICON is what a message from the channel shows beside its name: ${INBOX_ICONS.join(", ")} (default inbox).
--logo FILE.png uses your own picture instead: a PNG of ${LOGO_MIN_SIDE}-${LOGO_MAX_SIDE} pixels on each side, at most
${LOGO_MAX_BYTES / 1024} KB; transparency is kept, text and other metadata in the file are dropped. --icon ICON or
--icon default replaces it. Older messages show the new name and picture too.`

class UsageError extends Error {}

async function logoArg(icon: string | undefined, file: string | undefined): Promise<Record<string, unknown>> {
  if (file === undefined) return {}
  if (icon !== undefined) throw new UsageError("--icon and --logo do not mix")
  const info = statSync(file, { throwIfNoEntry: false })
  if (!info?.isFile()) throw new UsageError(`--logo: ${file} is not a file`)
  if (info.size > LOGO_MAX_BYTES) throw new UsageError(`--logo: at most ${LOGO_MAX_BYTES / 1024} KB`)
  const { features } = await rpc<{ features?: string[] }>("inbox.status")
  if (!features?.includes("logo"))
    throw new Error(`the running Rove daemon cannot take a logo; restart it (${ROVE_PRODUCT_NAME} daemon restart)`)
  return { logo: `data:image/png;base64,${readFileSync(file).toString("base64")}` }
}

const iconText = (icon: string | null): string =>
  icon?.startsWith("logo:") ? "its own logo" : `the ${icon ?? "inbox"} icon`

interface TokenRow {
  id: string
  name: string
  agent: boolean
  routineId: string | null
  routineName: string | null
  bot: { id: string; name: string | null; ready: boolean } | null
  pending?: boolean
  webhook?: { mode: "json" | "github"; since: string } | null
  noToken?: boolean
  rate: number
  burst: number
  daily?: number
  expiresAt?: string
  lastUsedAt: string | null
  last24h: { accepted: number; rejected: number }
  recent: { at: string; accepted: boolean; reason: string }[]
}

async function rpc<T>(name: string, payload: Record<string, unknown> = {}): Promise<T> {
  const session = await openDaemonSession()
  try {
    return (await session.client.request(name as never, payload)) as T
  } finally {
    session.close()
  }
}

const selfBot = () => {
  const task = process.env.ROVE_TASK_ID
  return task ? (listBots().find((bot) => bot.taskId === task) ?? null) : null
}

function ownerOnly(what: string): void {
  if (selfBot()) throw new Error(`${what} is the owner's to do: ask them to do it in Connectors → Webhooks`)
}

async function botTarget(bot: string): Promise<string> {
  const { features } = await rpc<{ features?: string[] }>("inbox.status")
  if (!features?.includes("bot"))
    throw new Error(
      `the running Rove daemon cannot send a channel to a bot; restart it (${ROVE_PRODUCT_NAME} daemon restart) and try again`,
    )
  if (bot !== "self") return bot
  const me = selfBot()
  if (!me) throw new Error("--bot self works only inside a bot's own session")
  return me.id
}

interface Secret {
  id: string
  name: string
  token: string
  url: string
  recipient: string
  command: string
  prompt: string
}

function printSecret(name: string, res: Secret, json: boolean | undefined): void {
  if (json) return void console.log(JSON.stringify(res, null, 2))
  console.log(`Token "${name}" (id ${res.id}). It is shown only now.\n`)
  console.log(`URL:     ${res.url}\nKey:     ${res.recipient}\nToken:   ${res.token}\n`)
  console.log(`Try it:\n  ${res.command}\n`)
  console.log(`Prompt for the agent that will send (paste it as is):\n\n${res.prompt}`)
}

interface Hook {
  id: string
  name: string
  webhook: { mode: "json" | "github"; since: string } | null
  webhookUrl?: string
  webhookSecret?: string
}

function printHook(name: string, res: Hook, json: boolean | undefined): void {
  if (json) return void console.log(JSON.stringify(res, null, 2))
  if (!res.webhookUrl)
    return void console.log(`The webhook of "${name}" (id ${res.id}) is off; its URL no longer works.`)
  const github = res.webhook?.mode === "github"
  console.log(`Webhook for "${name}" (id ${res.id}). It is shown only now.\n`)
  console.log(`URL:     ${res.webhookUrl}${github ? `\nSecret:  ${res.webhookSecret}` : ""}\n`)
  console.log(
    github
      ? "In GitHub: Settings → Webhooks → Add webhook. Payload URL is the URL, Content type application/json, Secret is the secret.\nOnly signed deliveries get in; the relay still sees their content."
      : `Whoever holds this URL can POST application/json into this channel (and its bot or routine), nothing more.\nKeep it private; the relay sees the content, so it is not end-to-end encrypted. Try it:\n  curl -sS -H 'content-type: application/json' -d '{"hello":"from a webhook"}' -w ' %{http_code}\\n' ${res.webhookUrl}`,
  )
}

async function tokenWebhookCmd(rest: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: { github: { type: "boolean" }, json: { type: "boolean" } },
  })
  const [ref, op] = positionals
  if (positionals.length !== 2 || (op !== "on" && op !== "rotate" && op !== "off"))
    throw new UsageError("token webhook needs a channel id or name and on, rotate or off")
  if (values.github && op !== "on") throw new UsageError("--github goes with on; rotate keeps the mode")
  ownerOnly("Changing a webhook")
  const res = await rpc<Hook>("inbox.tokenWebhook", { id: ref, op, ...(values.github ? { mode: "github" } : {}) })
  printHook(res.name, res, values.json)
}

const rateText = (perSecond: number): string =>
  perSecond >= 1
    ? `${perSecond}/s`
    : perSecond * 60 >= 1
      ? `${+(perSecond * 60).toFixed(2)}/m`
      : `${+(perSecond * 3600).toFixed(2)}/h`

async function tokenAddCmd(rest: string[]): Promise<void> {
  const { values } = parseArgs({
    args: rest,
    options: {
      name: { type: "string" },
      icon: { type: "string" },
      logo: { type: "string" },
      id: { type: "string" },
      agent: { type: "boolean" },
      to: { type: "string" },
      rate: { type: "string" },
      burst: { type: "string" },
      daily: { type: "string" },
      expires: { type: "string" },
      server: { type: "string" },
      bot: { type: "string" },
      webhook: { type: "string" },
      json: { type: "boolean" },
    },
  })
  if (!values.name) throw new UsageError("token add needs --name")
  if (values.webhook !== undefined && values.webhook !== "json" && values.webhook !== "github")
    throw new UsageError("--webhook is json or github")
  if (values.bot !== undefined && (values.agent || values.to))
    throw new UsageError("a channel goes to one place: --bot, --agent and --to do not mix")
  let burst: number | undefined
  if (values.burst !== undefined) {
    burst = parseStrictInt(values.burst, { min: 1 })
    if (burst === undefined) throw new UsageError(`--burst must be a positive integer (got "${values.burst}")`)
  }
  let daily: number | undefined
  if (values.daily !== undefined) {
    daily = parseStrictInt(values.daily, { min: 1 })
    if (daily === undefined) throw new UsageError(`--daily must be a positive integer (got "${values.daily}")`)
  }
  const bot = values.bot === undefined ? undefined : await botTarget(values.bot)
  const pending = bot !== undefined && selfBot() !== null && values.webhook === undefined
  if (values.webhook !== undefined) {
    ownerOnly("Making a webhook")
    const { features } = await rpc<{ features?: string[] }>("inbox.status")
    if (!features?.includes("webhook"))
      throw new Error(`the running Rove daemon cannot take webhooks; restart it (${ROVE_PRODUCT_NAME} daemon restart)`)
  }
  const res = await rpc<Secret & Partial<Hook> & { pending?: true; claim?: string; bot?: { id: string } | null }>(
    "inbox.tokenAdd",
    {
      name: values.name,
      ...(values.webhook ? { webhook: values.webhook } : {}),
      ...(bot ? { bot } : {}),
      ...(pending ? { pending: true } : {}),
      ...(values.id ? { id: values.id } : {}),
      ...(values.icon ? { icon: values.icon } : {}),
      ...(await logoArg(values.icon, values.logo)),
      ...(values.agent ? { agent: true } : {}),
      ...(values.to ? { to: values.to } : {}),
      ...(values.rate ? { rate: values.rate } : {}),
      ...(burst !== undefined ? { burst } : {}),
      ...(daily !== undefined ? { daily } : {}),
      ...(values.expires ? { expires: values.expires } : {}),
      ...(values.server ? { server: values.server } : {}),
    },
  )
  if (bot && res.bot?.id !== bot)
    throw new Error("the daemon did not bind the channel; restart it and check `token list`")
  if (res.webhookUrl) return printHook(values.name, res as Hook, values.json)
  if (res.pending) {
    const link = `[Get the token for ${values.name}](rove://inbox/${res.id}.${res.claim})`
    if (values.json)
      return void console.log(JSON.stringify({ id: res.id, name: res.name, pending: true, link }, null, 2))
    console.log(
      `Channel "${values.name}" (id ${res.id}) made; it goes to you and has no token yet, so nothing can send on it.
Put this link in your reply as it is. The owner presses it in this chat to get the address, key and token, once;
you never see them. Do not ask for them or repeat them if the owner pastes them.

${link}`,
    )
    return
  }
  printSecret(values.name, res, values.json)
}

async function tokenListCmd(rest: string[]): Promise<void> {
  const json = parseArgs({ args: rest, options: { json: { type: "boolean" } } }).values.json === true
  const res = await rpc<{ address: { url: string; recipient: string } | null; tokens: TokenRow[] }>("inbox.status")
  if (json) return void console.log(JSON.stringify(res, null, 2))
  if (!res.address) return void console.log(`No inbox yet: \`${CLI} token add\` makes one.`)
  console.log(`URL: ${res.address.url}\nKey: ${res.address.recipient}\n`)
  if (res.tokens.length === 0) console.log("No tokens.")
  for (const t of res.tokens) {
    const limits = [
      `${rateText(t.rate)} burst ${t.burst}`,
      t.daily ? `${t.daily}/day` : "",
      t.expiresAt ? `expires ${t.expiresAt}` : "",
    ]
    const target = t.bot
      ? `bot ${t.bot.ready ? t.bot.name : "(gone: messages are refused)"} (${t.bot.id})`
      : t.routineId
        ? `routine ${t.routineName ?? "(missing)"} (${t.routineId})`
        : t.agent
          ? "may start an agent"
          : "notify only"
    console.log(
      `${t.id}  ${t.name === t.id ? "" : `"${t.name}"  `}→ ${target}${t.pending ? "  (no token yet)" : t.noToken ? "  (no token)" : ""}${t.webhook ? `  webhook: ${t.webhook.mode === "github" ? "GitHub, signed" : "JSON link"}` : ""}  ${limits.filter(Boolean).join(", ")}\n` +
        `  last used ${t.lastUsedAt ?? "never"}; 24h: ${t.last24h.accepted} accepted, ${t.last24h.rejected} refused`,
    )
    for (const d of t.recent.slice(0, 5))
      console.log(
        `    ${d.at}  ${d.accepted ? (d.reason === "sent_to_bot" ? "handed to the bot's session" : d.reason === "handing_off" ? "being handed over" : "accepted") : `refused: ${d.reason}`}`,
      )
  }
}

async function tokenBindCmd(verb: "bind" | "unbind", rest: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: { bot: { type: "string" } },
  })
  if (positionals.length === 0)
    throw new UsageError(`token ${verb} needs channel ids or names (\`token list\` shows them)`)
  if (verb === "bind" && !values.bot) throw new UsageError("token bind needs --bot BOT")
  const me = selfBot()
  const bot = verb === "bind" ? await botTarget(values.bot as string) : null
  if (me && bot && bot !== me.id)
    throw new Error("a bot binds channels only to itself (--bot self); another bot's routes are the owner's to change")
  const res = await rpc<{
    bot: { id: string; name: string | null } | null
    changed: { id: string; name: string }[]
    unchanged: { id: string; name: string }[]
  }>("inbox.tokenBind", {
    ids: positionals,
    bot,
    ...(me ? { asBot: me.id, botTask: process.env.ROVE_TASK_ID } : {}),
  })
  const names = (rows: { name: string }[]) => rows.map((r) => `"${r.name}"`).join(", ")
  const where = res.bot ? (me ? "you" : (res.bot.name ?? res.bot.id)) : "notify only"
  if (res.unchanged.length)
    console.log(`Already ${res.bot ? `going to ${where}` : "notify only"}: ${names(res.unchanged)}.`)
  if (!res.changed.length) return
  console.log(
    res.bot
      ? `${names(res.changed)} now go${res.changed.length === 1 ? "es" : ""} to ${where}. Whoever already holds a token can start turns there and spend its engine quota; messages already received stay where they are.`
      : `${names(res.changed)} ${res.changed.length === 1 ? "is" : "are"} notify only again. ${me ? "You get" : "The bot gets"} nothing more from ${res.changed.length === 1 ? "it" : "them"}.`,
  )
  if (me) console.log("Tell the owner in one line what you bound or unbound, by name.")
}

async function tokenCmd(argv: string[]): Promise<void> {
  const [verb, ...rest] = argv
  if (!verb || verb === "--help" || verb === "-h" || verb === "help") {
    console.log(USAGE)
    if (!verb) process.exitCode = 2
    return
  }
  if (hasHelpFlag(rest)) {
    console.log(USAGE)
    return
  }
  if (verb === "add") return tokenAddCmd(rest)
  if (verb === "list") return tokenListCmd(rest)
  if (verb === "bind" || verb === "unbind") return tokenBindCmd(verb, rest)
  if (verb === "webhook") return tokenWebhookCmd(rest)
  if (verb === "issue") {
    if (rest.length !== 1 || rest[0]?.startsWith("-")) throw new UsageError("token issue needs an id")
    ownerOnly("Handing out a token")
    const res = await rpc<Secret>("inbox.tokenIssue", { id: rest[0] })
    printSecret(res.name, res, false)
    return
  }
  if (verb === "edit") {
    const options = { name: { type: "string" }, icon: { type: "string" }, logo: { type: "string" } } as const
    const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options })
    if (
      positionals.length !== 1 ||
      (values.name === undefined && values.icon === undefined && values.logo === undefined)
    )
      throw new UsageError("token edit needs one channel id or name and --name NAME, --icon ICON or --logo FILE.png")
    const res = await rpc<{ id: string; name: string; icon: string | null }>("inbox.tokenEdit", {
      id: positionals[0],
      ...(values.name !== undefined ? { name: values.name } : {}),
      ...(values.icon !== undefined ? { icon: values.icon === "default" ? null : values.icon } : {}),
      ...(await logoArg(values.icon, values.logo)),
    })
    console.log(`Channel ${res.id} is "${res.name}" with ${iconText(res.icon)}.`)
    return
  }
  if (verb === "revoke") {
    if (rest.length !== 1 || rest[0]?.startsWith("-")) {
      throw new UsageError("token revoke needs an id (`token list` shows it)")
    }
    const id = rest[0] as string
    const { revoked } = await rpc<{ revoked: boolean }>("inbox.tokenRevoke", { id })
    if (!revoked) throw new Error(`no token with id ${id}`)
    console.log(`Revoked ${id}.`)
    return
  }
  throw new UsageError(`unknown token verb: ${verb}`)
}

async function send(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      pubkey: { type: "string" },
      token: { type: "string" },
      text: { type: "string" },
      kind: { type: "string" },
      image: { type: "string", multiple: true },
    },
  })
  const url = positionals[0]
  if (!url || !values.pubkey || !values.token) throw new UsageError("send needs URL, --pubkey and --token")
  if (values.kind && values.kind !== "notify" && values.kind !== "agent")
    throw new UsageError("--kind is notify or agent")
  const text = values.text ?? readFileSync(0, "utf8")
  const body = await encryptEnvelope(values.pubkey, {
    token: values.token,
    ts: Math.floor(Date.now() / 1000),
    nonce: randomBytes(16).toString("hex"),
    text,
    kind: values.kind ?? "notify",
    ...(values.image ? { images: values.image.map((file) => readFileSync(file).toString("base64")) } : {}),
  })
  const res = await fetch(url, { method: "POST", body: body as BodyInit })
  const answer = (await res.text()).trim()
  console.log(`${res.status} ${answer}`)
  if (res.status !== 202) process.exitCode = 1
}

export async function runInboxSubcommand(argv: readonly string[]): Promise<void> {
  const [verb, ...rest] = argv
  try {
    if (!verb || verb === "--help" || verb === "-h" || verb === "help") {
      console.log(USAGE)
      return
    }
    if (!SUBCOMMAND_VERBS.inbox.includes(verb)) throw new UsageError(`unknown verb: ${verb}`)
    if (verb !== "token" && hasHelpFlag(rest)) {
      console.log(USAGE)
      return
    }
    if (verb === "token") return await tokenCmd(rest)
    if (verb === "rotate") {
      const { values } = parseArgs({ args: rest, options: { server: { type: "string" } } })
      const res = await rpc<{ url: string; recipient: string }>(
        "inbox.rotate",
        values.server ? { server: values.server } : {},
      )
      console.log(
        `New address; every old one stopped working. Give senders the new one:\nURL: ${res.url}\nKey: ${res.recipient}`,
      )
      return
    }
    if (verb === "send") return await send(rest)
    throw new UsageError(`unknown verb: ${verb}`)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const code = (err as { code?: string }).code
    const isUsage =
      err instanceof UsageError ||
      code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" ||
      code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE" ||
      code === "ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL"
    process.stderr.write(`${CLI}: ${message}\n`)
    if (isUsage) {
      process.stderr.write(`\n${USAGE}\n`)
      process.exit(2)
    }
    process.exit(1)
  }
}
