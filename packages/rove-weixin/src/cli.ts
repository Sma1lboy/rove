import { readFileSync, statSync } from "node:fs"
import { basename, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/path-home.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process"
import { renderUnicodeCompact } from "uqr"
import { REPLY_WINDOW_MS } from "./bridge.ts"
import { ILINK_BASE_URL, IlinkClient, resolveIlinkBaseUrl } from "./ilink.ts"
import { runQrLogin } from "./login.ts"
import { sendAttachment, sendBubbles } from "./send.ts"
import { WeixinStore } from "./store.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

const WEIXIN_USAGE = [
  `Usage: ${CLI_NAME} weixin <login|logout|status|allow|deny|send|agent>`,
  "",
  "Talk to Rove from WeChat (微信): chat with your WeChat agent, ask for status,",
  "message a task's agent, start a task. Rove never messages you on its own;",
  "only the agent does. The daemon must be running for messages to flow.",
  "",
  "Commands:",
  "  login               Show a QR code; scan it in WeChat to bind (re-run to re-bind)",
  "  logout              Remove the binding and its credentials",
  "  status              Binding, allowed senders, reply windows, undelivered messages",
  "  allow <user-id>     Let another WeChat user command Rove (ids: see status)",
  "  deny <user-id>      Revoke a user added with allow",
  "  send [text]         Message the owner (routines, scripts, agents). Text from the",
  "                      arguments, --file <path>, or stdin; --subject <line> prepends a header;",
  "                      --attach <path> (repeatable) sends a picture, video or any file",
  "  agent [<task-id> [tab-N]]  Show the WeChat agent and its conversations, or use an",
  "                      existing task for it; `agent off` returns to the WeChat project",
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
      if (rest.length > 0) usageError(`login takes no arguments (got "${rest[0]}")`)
      return await login(store)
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
    case "agent":
      return await bindAgent(store, rest)
    default:
      usageError(`"${verb}" has no handler`)
  }
}

async function login(store: WeixinStore): Promise<void> {
  const result = await runQrLogin(store, resolveIlinkBaseUrl(), {
    showQr: (url) => {
      process.stdout.write(`${renderUnicodeCompact(url)}\n`)
      process.stdout.write(`Or open: ${url}\n`)
    },
    say: (line) => process.stdout.write(`${line}\n`),
    sleep: (ms) => delay(ms),
    now: Date.now,
  }).catch((err: unknown) => fail(`login failed: ${err instanceof Error ? err.message : String(err)}`))
  if (!result.ok) fail(`login failed: ${result.reason}`)
  process.stdout.write(
    [
      "Bound. Send the bot `/help` from WeChat to try it.",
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
  const lines = [
    `Bound to bot ${account.accountId} since ${account.savedAt || "unknown"}`,
    `Daemon: ${(await daemonRunning()) ? "running" : `not running — \`${CLI_NAME} daemon start\``}`,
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
  const body = (
    file === "-" || (file === undefined && words.length === 0 && resolvedAttachments.length === 0)
      ? await readStdin()
      : file !== undefined
        ? readFileSync(resolve(expandTilde(file)), "utf8")
        : words.join(" ")
  ).trim()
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
  process.stdout.write("Sent.\n")
}

async function bindAgent(store: WeixinStore, args: readonly string[]): Promise<void> {
  const account = store.readAccount()
  if (!account) fail(`not bound — run \`${CLI_NAME} weixin login\` first`)
  const [ref, tab] = args
  if (!ref) {
    const live = store.readState(account.accountId).agent
    const lines = [
      account.agent
        ? `Using task ${account.agent.taskId}${account.agent.tab ? ` ${account.agent.tab}` : ""} (set with \`agent <task-id>\`).`
        : "Using the WeChat project Rove creates on the first plain message.",
    ]
    if (live) {
      lines.push(`Live conversation: ${live.taskId} ${live.tab}`, `Conversations (${live.conversations.length}):`)
      for (const c of live.conversations) lines.push(`  ${c.tab}  started ${new Date(c.startedAt).toISOString()}`)
    }
    process.stdout.write(`${lines.join("\n")}\n`)
    return
  }
  if (ref === "off") {
    const { agent: _dropped, ...rest } = account
    store.writeAccount(rest)
    process.stdout.write(
      account.agent ? "Back to the WeChat project Rove manages.\n" : "Already using the WeChat project Rove manages.\n",
    )
    return
  }
  if (tab !== undefined && !/^tab-[A-Za-z0-9-]+$/.test(tab)) usageError(`expected a tab id like tab-2, got "${tab}"`)
  const taskId = await resolveTaskId(ref)
  store.writeAccount({ ...account, agent: { taskId, ...(tab ? { tab } : {}) } })
  process.stdout.write(
    `Plain WeChat messages now go to ${taskId}${tab ? ` ${tab}` : ""}; commands need a leading / (/status), /new opens a new tab.
`,
  )
}

async function resolveTaskId(ref: string): Promise<string> {
  const client = await connectIfRunning().catch(() => null)
  if (!client) fail(`the daemon is not running — start it with \`${CLI_NAME} daemon start\``)
  try {
    const { tasks } = await client.request<{ tasks: { id: string }[] }>("task.list")
    const needle = ref.toLowerCase()
    const hits = tasks.filter((t) => t.id.toLowerCase() === needle || t.id.toLowerCase().endsWith(needle))
    if (hits.length === 1 && hits[0]) return hits[0].id
    fail(hits.length === 0 ? `no task matches "${ref}"` : `"${ref}" matches ${hits.length} tasks; use more characters`)
  } finally {
    client.close()
  }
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
