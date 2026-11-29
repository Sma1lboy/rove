/**
 * Relay Inbox RPCs (relay-inbox.ts): tokens and address for the CLI and web, `deliver` for the bridge. A delivery
 * becomes a session row in the External messages workspace: a notify with no engine, an agent message with one.
 */

import { randomBytes } from "node:crypto"
import { mkdir } from "node:fs/promises"
import { runAutomationOnce } from "./automation-runner.ts"
import { logDaemonError } from "./crash-log.ts"
import { optionalBoolean, optionalNumber, optionalString, requireString } from "./handler-validators.ts"
import { runnerDepsOf } from "./handlers-automations.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "./handlers.ts"
import { InboxMessageStore } from "./inbox-messages.ts"
import {
  type InboxAddress,
  type InboxToken,
  RelayInboxStore,
  agentPrompt,
  defaultInboxDir,
  defaultInboxMessagesPath,
  defaultInboxPath,
  inboxUrl,
  last24h,
  parseDuration,
  parseRate,
} from "./relay-inbox.ts"
import { externalMessagePrompt } from "./routine-prompt.ts"

let store: RelayInboxStore | null = null
/** One store per daemon home; tests point ROVE_HOME at a fresh dir before the first call. */
function inboxStore(): RelayInboxStore {
  const path = defaultInboxPath()
  if (store?.path !== path) store = new RelayInboxStore(path)
  return store
}

const messages = (): InboxMessageStore => new InboxMessageStore(defaultInboxMessagesPath())
const fromToken = (name: string): string => `inbox token \`${name}\``
/** The mark on every external-message session: clients gather them into one workspace below the projects. */
export const INBOX_CONNECTOR = "inbox"

/**
 * The row an accepted message shows as. Its title is the token's name and the hour, never the sender's words:
 * a title is read by other agents (`rove api list`) with no untrusted fence around it.
 */
async function openMessageTask(ctx: DaemonHandlerContext, from: string): Promise<string> {
  const dir = defaultInboxDir()
  await mkdir(dir, { recursive: true })
  // `sv-SE` prints local time as `2026-11-28 15:39:55`.
  const at = new Date().toLocaleString("sv-SE").slice(5, 16)
  const task = await ctx.orch.openDirectoryTask({ dir, title: `${from} ${at}` })
  await ctx.orch.setConnector(task.id, INBOX_CONNECTOR)
  return task.id
}

async function startOn(ctx: DaemonHandlerContext, taskId: string, prompt: string): Promise<void> {
  const outcome = await ctx.runtime.startTaskSessionWithPrompt(ctx.selfLink, taskId, prompt)
  if (!outcome.started) throw new Error(outcome.error ?? "the engine did not start")
}

/** `name` carries the code over the wire (DaemonError has no code field). */
class InboxError extends Error {
  constructor(message: string, code: string) {
    super(message)
    this.name = code
  }
}

const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/

/** An id from the name's ASCII letters (`Grok Bot` → `grok-bot`); a name with none gets `token-<hex>`. */
export function tokenIdFor(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/, "")
  return slug || `token-${randomBytes(3).toString("hex")}`
}

/** The one-line send, for a human or a script: build the envelope, encrypt it, post it. */
export function sendOneLiner(url: string, recipient: string, token: string): string {
  return `printf '%s' "$(jq -cn --arg text 'hello from my agent' --arg nonce "$(openssl rand -hex 16)" --argjson ts "$(date +%s)" '{token:"${token}",ts:$ts,nonce:$nonce,text:$text}')" | age -r ${recipient} | curl -sS -w ' %{http_code}\\n' --data-binary @- ${url}`
}

function publicAddress(address: InboxAddress | null) {
  return address ? { url: inboxUrl(address), recipient: address.recipient, server: address.server } : null
}

function tokenView(t: InboxToken, ctx: DaemonHandlerContext, now: number) {
  return {
    id: t.id,
    name: t.name,
    agent: t.agent === true || t.routineId !== undefined,
    routineId: t.routineId ?? null,
    routineName: t.routineId ? (ctx.automations.get(t.routineId)?.name ?? null) : null,
    rate: t.rate,
    burst: t.burst,
    ...(t.daily !== undefined ? { daily: t.daily } : {}),
    ...(t.expiresAt ? { expiresAt: t.expiresAt } : {}),
    createdAt: t.createdAt,
    lastUsedAt: t.lastUsedAt ?? null,
    last24h: last24h(t, now),
    recent: t.recent,
  }
}

export const INBOX_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "inbox.status",
    async handle(_payload, ctx) {
      const file = await inboxStore().read()
      const now = Date.now()
      return { address: publicAddress(file.address), tokens: file.tokens.map((t) => tokenView(t, ctx, now)) }
    },
  },
  {
    name: "inbox.tokenAdd",
    async handle(payload, ctx) {
      const name = requireString(payload, "name").trim()
      // Any script; no control characters, since the name lands in row titles and the untrusted fence.
      if (!name || name.length > 64 || /[\p{Cc}`]/u.test(name))
        throw new InboxError("name: 1-64 characters, no backticks or control characters", "BAD_NAME")
      const id = optionalString(payload, "id") ?? tokenIdFor(name)
      if (!ID.test(id)) throw new InboxError("id: lowercase letters, digits, - and _, at most 32", "BAD_ID")
      // Neither `agent` nor `to`: every message is a notify, whatever the sender asks for.
      const agent = optionalBoolean(payload, "agent") === true
      const to = optionalString(payload, "to")
      const routineId = to === undefined ? undefined : /^routine:(.+)$/.exec(to)?.[1]
      if (to !== undefined && !routineId) throw new InboxError(`--to must be routine:<id>, got ${to}`, "BAD_TARGET")
      if (routineId && !ctx.automations.get(routineId))
        throw new InboxError(`no routine ${routineId}`, "ROUTINE_NOT_FOUND")
      const rate = parseRate(optionalString(payload, "rate") ?? "2/s")
      if (rate === null) throw new InboxError("--rate is N/s, N/m or N/h", "BAD_RATE")
      const burst = optionalNumber(payload, "burst") ?? 5
      if (!Number.isInteger(burst) || burst < 1) throw new InboxError("--burst is a positive integer", "BAD_BURST")
      const daily = optionalNumber(payload, "daily")
      if (daily !== undefined && (!Number.isInteger(daily) || daily < 1))
        throw new InboxError("--daily is a positive integer", "BAD_DAILY")
      const expires = optionalString(payload, "expires")
      const ttl = expires === undefined ? undefined : parseDuration(expires)
      if (ttl === null) throw new InboxError("--expires is Nd or Nh", "BAD_EXPIRES")
      const address = await inboxStore().ensureAddress(optionalString(payload, "server"))
      const added = await inboxStore().addToken({
        id,
        name,
        ...(agent ? { agent: true as const } : {}),
        ...(routineId ? { routineId } : {}),
        rate,
        burst,
        ...(daily !== undefined ? { daily } : {}),
        ...(ttl !== undefined ? { expiresAt: new Date(Date.now() + ttl).toISOString() } : {}),
      })
      if ("error" in added)
        throw new InboxError(`a token with id ${id} exists; pass another id or revoke it first`, "ID_TAKEN")
      const url = inboxUrl(address)
      return {
        id,
        name,
        token: added.token,
        url,
        recipient: address.recipient,
        command: sendOneLiner(url, address.recipient, added.token),
        prompt: agentPrompt({
          url,
          recipient: address.recipient,
          token: added.token,
          rate,
          burst,
          agent: agent || !!routineId,
        }),
      }
    },
  },
  {
    name: "inbox.tokenRevoke",
    async handle(payload) {
      return { revoked: await inboxStore().revokeToken(requireString(payload, "id")) }
    },
  },
  {
    name: "inbox.rotate",
    async handle(payload) {
      return publicAddress(await inboxStore().rotate(optionalString(payload, "server")))
    },
  },
  {
    // The bridge asks what to serve: the relay, and the key that proves this machine owns the id.
    name: "inbox.agent",
    async handle() {
      const file = await inboxStore().read()
      const a = file.address
      return a && file.tokens.length > 0 ? { server: a.server, agentKey: a.agentKey, id: a.id } : { server: null }
    },
  },
  {
    // One ciphertext from the relay. The answer is the HTTP status the sender gets.
    name: "inbox.deliver",
    async handle(payload, ctx) {
      const body = Buffer.from(requireString(payload, "body"), "base64")
      const verdict = await inboxStore().deliver(
        new Uint8Array(body),
        (id) => ctx.automations.get(id)?.enabled === true,
      )
      if (!verdict.ok) return { status: verdict.status, reason: verdict.reason }
      const name = verdict.token.name
      const external = { from: fromToken(name), text: verdict.text }
      if (!verdict.agent || !verdict.token.routineId) {
        const taskId = await openMessageTask(ctx, name)
        await messages().add({ id: taskId, from: name, text: verdict.text })
        // The owner's default engine (the one `rove .` starts), in the background: the sender does not wait for it.
        if (verdict.agent)
          void startOn(ctx, taskId, externalMessagePrompt(external, true)).catch((err: unknown) =>
            logDaemonError("relay-inbox", err),
          )
        return { status: 202, reason: "accepted" }
      }
      const automation = ctx.automations.get(verdict.token.routineId)
      if (!automation) return { status: 409, reason: "routine_unavailable" }
      void runAutomationOnce(runnerDepsOf(ctx), automation, {
        scheduledFor: Date.now(),
        trigger: "webhook",
        event: {
          name: "inbox",
          summary: `inbox token "${name}"`,
          external,
        },
      }).catch((err: unknown) => logDaemonError("relay-inbox", err))
      return { status: 202, reason: "accepted" }
    },
  },
  {
    // What a notify row shows: who sent it, when, and the whole text.
    name: "inbox.message",
    async handle(payload) {
      const id = requireString(payload, "id")
      const message = await messages().get(id)
      if (!message) throw new InboxError(`no message ${id}`, "MESSAGE_NOT_FOUND")
      return message
    },
  },
  {
    // The owner hands a notify to an agent: its own row gets an engine, with the text fenced as untrusted.
    name: "inbox.toAgent",
    async handle(payload, ctx) {
      const id = requireString(payload, "id")
      const message = await messages().get(id)
      if (!message) throw new InboxError(`no message ${id}`, "MESSAGE_NOT_FOUND")
      await startOn(ctx, id, externalMessagePrompt({ from: fromToken(message.from), text: message.text }, false))
      return {}
    },
  },
]
