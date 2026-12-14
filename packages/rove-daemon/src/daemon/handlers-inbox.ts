import { randomBytes } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { runAutomationOnce } from "./automation-runner.ts"
import { logDaemonError } from "./crash-log.ts"
import { optionalBoolean, optionalNumber, optionalString, requireString } from "./handler-validators.ts"
import { runnerDepsOf } from "./handlers-automations.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "./handlers.ts"
import { type InboxMessage, InboxMessageStore } from "./inbox-messages.ts"
import {
  type InboxAddress,
  type InboxImage,
  type InboxToken,
  RelayInboxStore,
  agentPrompt,
  defaultInboxDir,
  defaultInboxImagesDir,
  defaultInboxMessagesPath,
  defaultInboxPath,
  inboxUrl,
  last24h,
  parseDuration,
  parseRate,
} from "./relay-inbox.ts"
import { externalMessagePrompt } from "./routine-prompt.ts"

let store: RelayInboxStore | null = null
function inboxStore(): RelayInboxStore {
  const path = defaultInboxPath()
  if (store?.path !== path) store = new RelayInboxStore(path)
  return store
}

const messages = (): InboxMessageStore => new InboxMessageStore(defaultInboxMessagesPath())
const fromToken = (name: string): string => `inbox token \`${name}\``
export const INBOX_CONNECTOR = "inbox"

const titleNow = (from: string): string => `${from} ${new Date().toLocaleString("sv-SE").slice(5, 16)}`

async function openMessageTask(ctx: DaemonHandlerContext, from: string): Promise<string> {
  const dir = defaultInboxDir()
  await mkdir(dir, { recursive: true })
  const task = await ctx.orch.openDirectoryTask({ dir, title: titleNow(from) })
  await ctx.orch.setConnector(task.id, INBOX_CONNECTOR)
  return task.id
}

async function saveImages(images: readonly InboxImage[]): Promise<string[]> {
  if (images.length === 0) return []
  const dir = defaultInboxImagesDir()
  await mkdir(dir, { recursive: true })
  return Promise.all(
    images.map(async (image) => {
      const ext = image.type === "image/jpeg" ? "jpg" : image.type.slice("image/".length)
      const path = join(dir, `inbox-${randomBytes(8).toString("hex")}.${ext}`)
      await writeFile(path, Buffer.from(image.data, "base64"), { mode: 0o600 })
      return path
    }),
  )
}

async function threadTask(ctx: DaemonHandlerContext, from: string): Promise<string> {
  const open = (await messages().threadsFrom(from)).find((id) => {
    const task = ctx.orch.getTask(id)
    return task && !task.archived && !ctx.tabs?.get(id).state?.tabs.length
  })
  return open ?? openMessageTask(ctx, from)
}

async function threadOf(id: string): Promise<{ from: string; text: string; all: InboxMessage[] }> {
  const all = await messages().thread(id)
  const last = all.at(-1)
  if (!last) throw new InboxError(`no message ${id}`, "MESSAGE_NOT_FOUND")
  const withImages = (m: InboxMessage): string =>
    m.images?.length ? `${m.text}\n\nPictures sent with it: ${m.images.join(", ")}` : m.text
  const text = all.length === 1 ? withImages(last) : all.map((m) => `[${m.at}]\n${withImages(m)}`).join("\n\n")
  return { from: last.from, text, all }
}

async function startOn(ctx: DaemonHandlerContext, taskId: string, prompt: string): Promise<void> {
  const outcome = await ctx.runtime.startTaskSessionWithPrompt(ctx.selfLink, taskId, prompt)
  if (!outcome.started) throw new Error(outcome.error ?? "the engine did not start")
}

class InboxError extends Error {
  constructor(message: string, code: string) {
    super(message)
    this.name = code
  }
}

const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/

export function tokenIdFor(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/, "")
  return slug || `token-${randomBytes(3).toString("hex")}`
}

export function sendOneLiner(url: string, recipient: string, token: string): string {
  return `printf '%s' "$(jq -cn --arg text 'hello from my agent' --arg nonce "$(openssl rand -hex 16)" --argjson ts "$(date +%s)" '{token:"${token}",ts:$ts,nonce:$nonce,text:$text}')" | age -r ${recipient} | curl -sS -w ' %{http_code}\\n' --data-binary @- ${url}`
}

function publicAddress(address: InboxAddress | null) {
  return address ? { url: inboxUrl(address), recipient: address.recipient, server: address.server } : null
}

async function tokenView(t: InboxToken, ctx: DaemonHandlerContext, now: number) {
  const taskId = (await messages().threadsFrom(t.name)).find((id) => {
    const task = ctx.orch.getTask(id)
    return task && !task.archived
  })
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
    taskId: taskId ?? null,
  }
}

export const INBOX_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "inbox.status",
    async handle(_payload, ctx) {
      const file = await inboxStore().read()
      const now = Date.now()
      return {
        address: publicAddress(file.address),
        tokens: await Promise.all(file.tokens.map((t) => tokenView(t, ctx, now))),
      }
    },
  },
  {
    name: "inbox.tokenAdd",
    async handle(payload, ctx) {
      const name = requireString(payload, "name").trim()
      if (!name || name.length > 64 || /[\p{Cc}`]/u.test(name))
        throw new InboxError("name: 1-64 characters, no backticks or control characters", "BAD_NAME")
      const id = optionalString(payload, "id") ?? tokenIdFor(name)
      if (!ID.test(id)) throw new InboxError("id: lowercase letters, digits, - and _, at most 32", "BAD_ID")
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
    name: "inbox.agent",
    async handle() {
      const file = await inboxStore().read()
      const a = file.address
      return a && file.tokens.length > 0 ? { server: a.server, agentKey: a.agentKey, id: a.id } : { server: null }
    },
  },
  {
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
        const taskId = verdict.agent ? await openMessageTask(ctx, name) : await threadTask(ctx, name)
        const images = await saveImages(verdict.images)
        await messages().add({ id: taskId, from: name, text: verdict.text, ...(images.length ? { images } : {}) })
        await ctx.orch.setTitle(taskId, titleNow(name))
        // no engine turn follows a notify, so nothing else would mark the row unread
        if (!verdict.agent) await ctx.inbox.record(taskId, "turn-complete", undefined, null)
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
    name: "inbox.message",
    async handle(payload) {
      const { all } = await threadOf(requireString(payload, "id"))
      return { ...all.at(-1), messages: all }
    },
  },
  {
    name: "inbox.toAgent",
    async handle(payload, ctx) {
      const id = requireString(payload, "id")
      const { from, text } = await threadOf(id)
      await startOn(ctx, id, externalMessagePrompt({ from: fromToken(from), text }, false))
      return {}
    },
  },
]
