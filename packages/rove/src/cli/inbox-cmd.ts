import { randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { openDaemonSession } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { hasHelpFlag, parseStrictInt } from "@sma1lboy/rove-core/lib/argv.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { encryptEnvelope } from "@sma1lboy/rove-daemon/daemon/relay-inbox"

const CLI = `${ROVE_PRODUCT_NAME} inbox`

const USAGE = `Usage:
  ${CLI} token add --name NAME [--id ID] [--agent] [--to routine:ID] [--rate 2/s] [--burst 5] [--daily N] [--expires 30d] [--server URL] [--json]
  ${CLI} token list [--json]
  ${CLI} token revoke ID
  ${CLI} rotate [--server URL]        new address and key; every old address stops working
  ${CLI} send URL --pubkey KEY --token TOKEN [--kind notify|agent] [--text TEXT] [--image FILE]...   (text from stdin without --text)

An end-to-end encrypted inbox outside agents post to through the relay. Each message becomes a row
in the External messages workspace. A "notify" message is only shown. An "agent" message starts
your default engine on it, marked untrusted, and only for a token made with --agent; any other
token's messages are always shown only. --to makes an agent message start that routine instead.
NAME is what you read (any language); ID is the handle revoke takes, lowercase ASCII, made from NAME
when not given (or token-<hex> when NAME has no ASCII letters).`

class UsageError extends Error {}

interface TokenRow {
  id: string
  name: string
  agent: boolean
  routineId: string | null
  routineName: string | null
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

const rateText = (perSecond: number): string =>
  perSecond >= 1
    ? `${perSecond}/s`
    : perSecond * 60 >= 1
      ? `${+(perSecond * 60).toFixed(2)}/m`
      : `${+(perSecond * 3600).toFixed(2)}/h`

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
  if (verb === "add") {
    const { values } = parseArgs({
      args: rest,
      options: {
        name: { type: "string" },
        id: { type: "string" },
        agent: { type: "boolean" },
        to: { type: "string" },
        rate: { type: "string" },
        burst: { type: "string" },
        daily: { type: "string" },
        expires: { type: "string" },
        server: { type: "string" },
        json: { type: "boolean" },
      },
    })
    if (!values.name) throw new UsageError("token add needs --name")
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
    const res = await rpc<{
      id: string
      token: string
      url: string
      recipient: string
      command: string
      prompt: string
    }>("inbox.tokenAdd", {
      name: values.name,
      ...(values.id ? { id: values.id } : {}),
      ...(values.agent ? { agent: true } : {}),
      ...(values.to ? { to: values.to } : {}),
      ...(values.rate ? { rate: values.rate } : {}),
      ...(burst !== undefined ? { burst } : {}),
      ...(daily !== undefined ? { daily } : {}),
      ...(values.expires ? { expires: values.expires } : {}),
      ...(values.server ? { server: values.server } : {}),
    })
    if (values.json) return void console.log(JSON.stringify(res, null, 2))
    console.log(`Token "${values.name}" (id ${res.id}) added. It is shown only now.\n`)
    console.log(`URL:     ${res.url}\nKey:     ${res.recipient}\nToken:   ${res.token}\n`)
    console.log(`Try it:\n  ${res.command}\n`)
    console.log(`Prompt for the agent that will send (paste it as is):\n\n${res.prompt}`)
    return
  }
  if (verb === "list") {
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
      console.log(
        `${t.id}  ${t.name === t.id ? "" : `"${t.name}"  `}→ ${t.routineId ? `routine ${t.routineName ?? "(missing)"} (${t.routineId})` : t.agent ? "may start an agent" : "notify only"}  ${limits.filter(Boolean).join(", ")}\n` +
          `  last used ${t.lastUsedAt ?? "never"}; 24h: ${t.last24h.accepted} accepted, ${t.last24h.rejected} refused`,
      )
      for (const d of t.recent.slice(0, 5))
        console.log(`    ${d.at}  ${d.accepted ? "accepted" : `refused: ${d.reason}`}`)
    }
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
