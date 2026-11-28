/** Relay Inbox RPCs (relay-inbox.ts): tokens and address for the CLI and web, `deliver` for the bridge. */

import { runAutomationOnce } from "./automation-runner.ts"
import { logDaemonError } from "./crash-log.ts"
import { optionalNumber, optionalString, requireString } from "./handler-validators.ts"
import { runnerDepsOf } from "./handlers-automations.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "./handlers.ts"
import {
  type InboxAddress,
  type InboxToken,
  RelayInboxStore,
  agentPrompt,
  defaultInboxPath,
  inboxUrl,
  last24h,
  parseDuration,
  parseRate,
} from "./relay-inbox.ts"

let store: RelayInboxStore | null = null
/** One store per daemon home; tests point ROVE_HOME at a fresh dir before the first call. */
function inboxStore(): RelayInboxStore {
  const path = defaultInboxPath()
  if (store?.path !== path) store = new RelayInboxStore(path)
  return store
}

/** `name` carries the code over the wire (DaemonError has no code field). */
class InboxError extends Error {
  constructor(message: string, code: string) {
    super(message)
    this.name = code
  }
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/

/** The one-line send, for a human or a script: build the envelope, encrypt it, post it. */
export function sendOneLiner(url: string, recipient: string, token: string): string {
  return `printf '%s' "$(jq -cn --arg text 'hello from my agent' --arg nonce "$(openssl rand -hex 16)" --argjson ts "$(date +%s)" '{token:"${token}",ts:$ts,nonce:$nonce,text:$text}')" | age -r ${recipient} | curl -sS -w ' %{http_code}\\n' --data-binary @- ${url}`
}

function publicAddress(address: InboxAddress | null) {
  return address ? { url: inboxUrl(address), recipient: address.recipient, server: address.server } : null
}

function tokenView(t: InboxToken, ctx: DaemonHandlerContext, now: number) {
  return {
    name: t.name,
    routineId: t.routineId,
    routineName: ctx.automations.get(t.routineId)?.name ?? null,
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
      const name = requireString(payload, "name")
      if (!NAME.test(name)) throw new InboxError("name: letters, digits, - and _, at most 32", "BAD_NAME")
      const to = requireString(payload, "to")
      const routineId = /^routine:(.+)$/.exec(to)?.[1]
      if (!routineId) throw new InboxError(`--to must be routine:<id>, got ${to}`, "BAD_TARGET")
      if (!ctx.automations.get(routineId)) throw new InboxError(`no routine ${routineId}`, "ROUTINE_NOT_FOUND")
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
        name,
        routineId,
        rate,
        burst,
        ...(daily !== undefined ? { daily } : {}),
        ...(ttl !== undefined ? { expiresAt: new Date(Date.now() + ttl).toISOString() } : {}),
      })
      if ("error" in added) throw new InboxError(`a token named ${name} exists; revoke it first`, "NAME_TAKEN")
      const url = inboxUrl(address)
      return {
        name,
        token: added.token,
        url,
        recipient: address.recipient,
        command: sendOneLiner(url, address.recipient, added.token),
        prompt: agentPrompt({ url, recipient: address.recipient, token: added.token, rate, burst }),
      }
    },
  },
  {
    name: "inbox.tokenRevoke",
    async handle(payload) {
      return { revoked: await inboxStore().revokeToken(requireString(payload, "name")) }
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
      const automation = ctx.automations.get(verdict.token.routineId)
      if (!automation) return { status: 409, reason: "routine_unavailable" }
      const name = verdict.token.name
      void runAutomationOnce(runnerDepsOf(ctx), automation, {
        scheduledFor: Date.now(),
        trigger: "webhook",
        event: {
          name: "inbox",
          summary: `inbox token "${name}"`,
          external: { from: `inbox token \`${name}\``, text: verdict.text },
        },
      }).catch((err: unknown) => logDaemonError("relay-inbox", err))
      return { status: 202, reason: "accepted" }
    },
  },
]
