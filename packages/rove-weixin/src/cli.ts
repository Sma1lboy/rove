import { readFileSync, statSync } from "node:fs"
import { basename, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { botOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { getBot } from "@sma1lboy/rove-core/bots/store.ts"
import { withoutReactions } from "@sma1lboy/rove-core/cards/react.ts"
import { connectorHealthIn, connectorHealthText } from "@sma1lboy/rove-core/connectors/health.ts"
import { readConnectorHealth } from "@sma1lboy/rove-core/connectors/read-health.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { sentLine } from "@sma1lboy/rove-core/lib/pure/connector-sent.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { renderUnicodeCompact } from "uqr"
import { REPLY_WINDOW_MS } from "./bridge.ts"
import { ILINK_BASE_URL, IlinkClient, resolveIlinkBaseUrl } from "./ilink.ts"
import { runQrLogin } from "./login.ts"
import { sendAttachment, sendBubbles } from "./send.ts"
import { WeixinStore } from "./store.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export const WEIXIN_USAGE = [
  `Usage: ${CLI_NAME} weixin <login|logout|status|allow|deny|send|bot>`,
  "",
  "WeChat (微信) is one bot's way in: what you send from WeChat goes to that bot and",
  "it answers there. Rove never messages you on its own; only the bot does. The",
  "daemon must be running for messages to flow.",
  "",
  "Commands:",
  "  login [--bot <id>]  Show a QR code; scan it in WeChat to bind (re-run to re-bind).",
  "                      --bot connects it to that bot; without it, pick a bot afterwards",
  "  logout              Remove the binding and its credentials",
  "  status              Whether messages arrive, binding, allowed senders, reply windows, undelivered messages",
  "  allow <user-id>     Let another WeChat user talk to the bot (ids: see status);",
  "                      commands such as /status stay yours",
  "  deny <user-id>      Revoke a user added with allow",
  "  send [text]         Message the owner (routines, scripts, agents). Text from the",
  "                      arguments, --file <path>, or stdin; --subject <line> prepends a header;",
  "                      --attach <path> (repeatable) sends a picture, video or any file",
  "  bot [<id>|off]      Show which bot WeChat is connected to, connect it to another",
  "                      (ids: `rove api bots`), or `off` to leave it with no bot",
  "",
].join("\n")

function usageError(message: string): never {
  process.stderr.write(`${CLI_NAME} weixin: ${message}\n\n${WEIXIN_USAGE}\n`)
  process.exit(2)
}

function fail(message: string): never {
  process.stderr.write(`${CLI_NAME} weixin: ${message}\n`)
  process.exit(1)
}

function age(ms: number): string {
  const m = Math.floor(ms / 60_000)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  return h < 48 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`
}

export async function runWeixinCli(argv: readonly string[]): Promise<void> {
  const [verb, ...rest] = argv
  if (!verb || verb === "--help" || verb === "-h" || verb === "help") {
    process.stdout.write(`${WEIXIN_USAGE}\n`)
    return
  }
  if (!SUBCOMMAND_VERBS.weixin.includes(verb)) usageError(`unknown verb "${verb}"`)
  if (rest.includes("--help") || rest.includes("-h")) {
    const beforeDashDash = rest.indexOf("--")
    const helpIdx = rest.findIndex((a) => a === "--help" || a === "-h")
    if (beforeDashDash === -1 || helpIdx < beforeDashDash) {
      process.stdout.write(`${WEIXIN_USAGE}\n`)
      return
    }
  }
  const store = new WeixinStore()
  switch (verb) {
    case "login":
      if (rest.length > 0 && (rest[0] !== "--bot" || rest.length !== 2))
        usageError(`login takes only --bot <id> (got "${rest[0]}")`)
      if (rest[1] && !getBot(rest[1])) fail(`no bot "${rest[1]}"`)
      return await login(store, rest[1])
    case "logout":
      if (rest.length > 0) usageError(`logout takes no arguments (got "${rest[0]}")`)
      process.stdout.write(store.clearAccount() ? "WeChat binding removed.\n" : "No WeChat binding to remove.\n")
      return
    case "status":
      if (rest.length > 0) usageError(`status takes no arguments (got "${rest[0]}")`)
      return await status(store)
    case "allow":
    case "deny":
      if (rest.length > 1) usageError(`${verb} takes one user id`)
      if (rest[0]?.startsWith("-")) usageError(`unknown flag "${rest[0]}"`)
      return editAllow(store, verb, rest[0])
    case "send":
      return await send(store, rest)
    case "bot":
      if (rest.length > 1) usageError("bot takes one id, or off")
      return bindBot(store, rest[0])
    default:
      usageError(`"${verb}" has no handler`)
  }
}

async function login(store: WeixinStore, bot?: string): Promise<void> {
  const result = await runQrLogin(
    store,
    resolveIlinkBaseUrl(),
    {
      showQr: (url) => {
        process.stdout.write(`${renderUnicodeCompact(url)}\n`)
        process.stdout.write(`Or open: ${url}\n`)
      },
      say: (line) => process.stdout.write(`${line}\n`),
      sleep: (ms) => delay(ms),
      now: Date.now,
    },
    fetch,
    undefined,
    bot,
  ).catch((err: unknown) => fail(`login failed: ${err instanceof Error ? err.message : String(err)}`))
  if (!result.ok) fail(`login failed: ${result.reason}`)
  process.stdout.write(
    [
      result.account.bot
        ? `Bound, and connected to the bot "${result.account.bot}". Say something to it from WeChat.`
        : `Bound, but not connected to a bot yet: pick one in a bot's panel in Rove, or \`${CLI_NAME} weixin bot <id>\`.`,
      `Credentials: ${store.accountPath} (owner-only)`,
      (await daemonRunning())
        ? "The running daemon picks this up within seconds."
        : `The daemon is not running — start it with \`${CLI_NAME} daemon start\`.`,
      "",
    ].join("\n"),
  )
}

async function daemonRunning(): Promise<boolean> {
  const client = await connectIfRunning().catch(() => null)
  client?.close()
  return client !== null
}

async function status(store: WeixinStore): Promise<void> {
  const account = store.readAccount()
  if (!account) {
    process.stdout.write(`Not bound. Run \`${CLI_NAME} weixin login\`.\n`)
    return
  }
  const state = store.readState(account.accountId)
  const now = Date.now()
  const { state: arriving, fix } = connectorHealthText(
    "weixin",
    connectorHealthIn("weixin", await readConnectorHealth()),
    t,
  )
  const lines = [
    `WeChat: ${arriving}${fix ? `. ${fix}` : ""}`,
    `Bound to bot ${account.accountId} since ${account.savedAt || "unknown"}`,
    `Answered by: ${(account.bot && getBot(account.bot)?.name) || `no bot — \`${CLI_NAME} weixin bot <id>\``}`,
    `Owner: ${account.ownerUserId || "(unknown — re-run login)"}`,
    `Allowed: ${account.allow.length > 0 ? account.allow.join(", ") : "owner only"}`,
  ]
  const peers = Object.entries(state.peers)
  if (peers.length > 0) {
    lines.push("Reply windows:")
    for (const [id, peer] of peers)
      lines.push(
        `  ${id}  last message ${age(now - peer.lastInboundAt)} — ${now - peer.lastInboundAt <= REPLY_WINDOW_MS ? "open" : "closed"}`,
      )
  }
  if (state.rejected.length > 0) {
    lines.push(`Refused senders (\`${CLI_NAME} weixin allow <id>\` to let one in):`)
    for (const r of state.rejected) lines.push(`  ${r.userId}  ${age(now - r.at)}`)
  }
  const undelivered = store.readUndelivered()
  if (undelivered.length > 0) {
    const last = undelivered[undelivered.length - 1]
    lines.push(`Undelivered messages: ${undelivered.length} (${store.undeliveredPath})`)
    if (last) lines.push(`  latest ${last.at}: ${last.reason}`)
  }
  process.stdout.write(`${lines.join("\n")}\n`)
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk)
  return Buffer.concat(chunks).toString("utf8")
}

async function send(store: WeixinStore, args: readonly string[]): Promise<void> {
  let subject: string | undefined
  let file: string | undefined
  const attachments: string[] = []
  const words: string[] = []
  let literal = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ""
    if (!literal && a === "--") {
      literal = true
      continue
    }
    if (!literal && (a === "--subject" || a === "-s")) {
      const value = args[++i]
      if (value === undefined) usageError(`${a} needs a value`)
      subject = value
    } else if (!literal && a.startsWith("--subject=")) {
      subject = a.slice("--subject=".length)
    } else if (!literal && (a === "--file" || a === "-f")) {
      const value = args[++i]
      if (value === undefined) usageError(`${a} needs a value`)
      file = value
    } else if (!literal && a.startsWith("--file=")) {
      file = a.slice("--file=".length)
    } else if (!literal && (a === "--attach" || a === "-a")) {
      const path = args[++i]
      if (path === undefined) usageError("--attach needs a path")
      attachments.push(path)
    } else if (!literal && a.startsWith("--attach=")) {
      const path = a.slice("--attach=".length)
      if (!path) usageError("--attach needs a path")
      attachments.push(path)
    } else if (!literal && a.startsWith("-") && a !== "-") {
      usageError(`unknown flag "${a}" (pass "--" before message text starting with "-")`)
    } else {
      words.push(a)
    }
  }
  if (file !== undefined && words.length > 0) usageError("pass the text or --file, not both")
  const resolvedAttachments = attachments.map((path) => resolve(expandTilde(path)))
  for (const path of resolvedAttachments)
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) fail(`no such file: ${path}`)
  const written = (
    file === "-" || (file === undefined && words.length === 0 && resolvedAttachments.length === 0)
      ? await readStdin()
      : file !== undefined
        ? readFileSync(resolve(expandTilde(file)), "utf8")
        : words.join(" ")
  ).trim()
  const body = botOfTask(process.env.ROVE_TASK_ID) ? withoutReactions(written).trim() : written
  if (!body && !subject && resolvedAttachments.length === 0) usageError("nothing to send")
  const text = subject ? (body ? `${subject}\n${body}` : subject) : body
  const unsent = (rest: string, paths: readonly string[]) =>
    [rest, ...paths.map((path) => `[attachment: ${resolve(path)}]`)].filter(Boolean).join("\n")

  const account = store.readAccount()
  if (!account) fail(`not bound — run \`${CLI_NAME} weixin login\` first`)
  const to = account.ownerUserId
  if (!to) fail(`the binding has no owner id — re-run \`${CLI_NAME} weixin login\``)
  const peer = store.readState(account.accountId).peers[to]
  const now = Date.now()
  if (!peer || now - peer.lastInboundAt > REPLY_WINDOW_MS) {
    const reason = peer ? "reply window closed (>24h since their last message)" : "no message from the owner yet"
    store.appendUndelivered({ at: new Date(now).toISOString(), to, reason, text: unsent(text, resolvedAttachments) })
    fail(`not sent: ${reason}. WeChat only lets the bot write within a day of your last message to it.`)
  }
  const client = new IlinkClient(account.baseUrl || ILINK_BASE_URL, account.token)
  const token = peer.contextToken ?? null
  if (text) {
    const result = await sendBubbles(client, to, text, token, (ms) => delay(ms))
    if (!result.ok) {
      store.appendUndelivered({
        at: new Date().toISOString(),
        to,
        reason: result.reason,
        text: unsent(result.rest, resolvedAttachments),
      })
      fail(`not sent: ${result.reason}`)
    }
  }
  for (const [i, path] of resolvedAttachments.entries()) {
    const reason = await sendAttachment(client, to, path, token, (ms) => delay(ms))
    if (reason) {
      store.appendUndelivered({
        at: new Date().toISOString(),
        to,
        reason,
        text: unsent("", resolvedAttachments.slice(i)),
      })
      fail(`${basename(path)} not sent: ${reason}`)
    }
  }
  store.recordOutbound(to, Date.now())
  process.stdout.write(`${sentLine({ connector: "weixin", text, files: resolvedAttachments })}\n`)
}

function bindBot(store: WeixinStore, ref: string | undefined): void {
  const account = store.readAccount()
  if (!account) fail(`not bound — run \`${CLI_NAME} weixin login\` first`)
  if (!ref) {
    const bot = account.bot ? getBot(account.bot) : null
    process.stdout.write(
      bot
        ? `WeChat is connected to the bot ${bot.name} (${bot.id}).\n`
        : `WeChat is not connected to a bot: messages are not answered. Connect one with \`${CLI_NAME} weixin bot <id>\`.\n`,
    )
    return
  }
  if (ref === "off") {
    store.writeAccount({ ...account, bot: null })
    process.stdout.write("WeChat is no longer connected to a bot.\n")
    return
  }
  const bot = getBot(ref) ?? fail(`no bot "${ref}" — list them with \`${CLI_NAME} api bots\``)
  store.writeAccount({ ...account, bot: bot.id })
  process.stdout.write(`WeChat messages now go to the bot ${bot.name}.\n`)
}

function editAllow(store: WeixinStore, verb: "allow" | "deny", userId: string | undefined): void {
  if (!userId) usageError(`${verb} needs a WeChat user id (see \`${CLI_NAME} weixin status\`)`)
  const account = store.readAccount()
  if (!account) fail(`not bound — run \`${CLI_NAME} weixin login\` first`)
  const allow =
    verb === "allow" ? [...new Set([...account.allow, userId])] : account.allow.filter((id) => id !== userId)
  store.writeAccount({ ...account, allow })
  process.stdout.write(
    verb === "allow"
      ? `Allowed ${userId}.\n`
      : allow.length === account.allow.length
        ? `${userId} was not on the list.\n`
        : `Removed ${userId}.\n`,
  )
}
