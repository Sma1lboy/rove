import { randomBytes, randomUUID } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { runAutomationOnce } from "../../automations/automation-runner.ts"
import { botChannelPrompt, externalMessagePrompt } from "../../automations/routine-prompt.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { agentPrompt } from "../../stores/inbox/inbox-agent-prompt.ts"
import type { InboxChannelLike, InboxMessage } from "../../stores/inbox/inbox-messages.ts"
import {
  type InboxAddress,
  type InboxBotBinding,
  type InboxImage,
  type InboxToken,
  type InboxTokenView,
  defaultInboxDir,
  defaultInboxImagesDir,
  inboxUrl,
  last24h,
  parseDuration,
  parseRate,
} from "../../stores/inbox/relay-inbox.ts"
import { optionalBoolean, optionalNumber, optionalString, requireString } from "../handler-validators.ts"
import { runnerDepsOf } from "../handlers-automations.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import {
  INBOX_EDIT_HANDLER,
  InboxError,
  iconOf,
  inboxStore,
  messages,
  nameOf,
  nameTaken,
} from "./handlers-inbox-edit.ts"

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

async function threadTask(ctx: DaemonHandlerContext, t: InboxToken): Promise<string> {
  const { tokens } = await inboxStore().read()
  const open = (await messages().threadsOf(t, tokens)).find((id) => {
    const task = ctx.orch.getTask(id)
    return task && !task.archived && !ctx.tabs?.get(id).state?.tabs.length
  })
  return open ?? openMessageTask(ctx, t.name)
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

const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/

export function sendOneLiner(url: string, recipient: string, token: string): string {
  return `printf '%s' "$(jq -cn --arg text 'hello from my agent' --arg nonce "$(openssl rand -hex 16)" --argjson ts "$(date +%s)" '{token:"${token}",ts:$ts,nonce:$nonce,text:$text}')" | age -r ${recipient} | curl -sS -w ' %{http_code}\\n' --data-binary @- ${url}`
}

function publicAddress(address: InboxAddress | null) {
  return address ? { url: inboxUrl(address), recipient: address.recipient, server: address.server } : null
}

function expectOf(payload: unknown): InboxTokenView | undefined {
  const raw = payload && typeof payload === "object" ? (payload as { expect?: unknown }).expect : undefined
  if (raw === undefined) return undefined
  const e = raw as { createdAt?: unknown; bot?: { id?: unknown; createdAt?: unknown } | null }
  const bot = e?.bot
  if (
    !e ||
    typeof e.createdAt !== "string" ||
    (bot !== null && (typeof bot?.id !== "string" || typeof bot.createdAt !== "string"))
  )
    throw new InboxError("expect: {createdAt, bot: {id, createdAt} | null}", "BAD_ARGS")
  const issued = (e as { issuedAt?: unknown }).issuedAt
  if (issued !== undefined && issued !== null && typeof issued !== "string")
    throw new InboxError("expect.issuedAt: a time or null", "BAD_ARGS")
  return {
    createdAt: e.createdAt,
    bot: bot ? { id: bot.id as string, createdAt: bot.createdAt as string } : null,
    ...(issued !== undefined ? { issuedAt: issued } : {}),
  }
}

function boundBot(ctx: DaemonHandlerContext, binding: InboxBotBinding | undefined) {
  if (!binding) return null
  const bot = ctx.runtime.botInfo?.(binding.id) ?? null
  const ready = bot?.createdAt === binding.createdAt && !bot.paused
  return {
    id: binding.id,
    createdAt: binding.createdAt,
    name: bot?.createdAt === binding.createdAt ? bot.name : null,
    ready,
    taskId: ready ? (bot.taskId ?? null) : null,
  }
}

function bindingFor(ctx: DaemonHandlerContext, id: string): InboxBotBinding {
  if (!ctx.runtime.botInfo) throw new InboxError("this Rove cannot bind channels to bots", "BOT_UNSUPPORTED")
  const bot = ctx.runtime.botInfo(id)
  if (!bot) throw new InboxError(`no bot ${id}`, "BOT_NOT_FOUND")
  return { id, createdAt: bot.createdAt }
}

async function secretReply(t: InboxToken, token: string, ctx: DaemonHandlerContext) {
  const address = await inboxStore().ensureAddress()
  const url = inboxUrl(address)
  return {
    id: t.id,
    name: t.name,
    token,
    url,
    recipient: address.recipient,
    command: sendOneLiner(url, address.recipient, token),
    prompt: agentPrompt({
      url,
      recipient: address.recipient,
      token,
      rate: t.rate,
      burst: t.burst,
      agent: t.agent === true || !!t.routineId,
      ...(t.bot ? { bot: boundBot(ctx, t.bot)?.name ?? t.bot.id } : {}),
    }),
    bot: boundBot(ctx, t.bot),
  }
}

async function botRows(ctx: DaemonHandlerContext): Promise<string[]> {
  const tabs = ctx.tabs
  if (!tabs) return []
  const { tokens } = await inboxStore().read()
  const ready = new Set(tokens.filter((t) => boundBot(ctx, t.bot)?.ready))
  if (ready.size === 0) return []
  const keep = (c: InboxChannelLike) => ready.has(c as InboxToken)
  return (await messages().threadsOnlyFrom(tokens, keep)).filter((id) => {
    const task = ctx.orch.getTask(id)
    return task?.connector === INBOX_CONNECTOR && !task.archived && !tabs.get(id).state?.tabs.length
  })
}

function tokenView(t: InboxToken, ctx: DaemonHandlerContext, now: number, threads: readonly string[]) {
  const taskId = threads.find((id) => {
    const task = ctx.orch.getTask(id)
    return task && !task.archived
  })
  return {
    id: t.id,
    name: t.name,
    icon: t.icon ?? null,
    agent: t.agent === true || t.routineId !== undefined,
    routineId: t.routineId ?? null,
    routineName: t.routineId ? (ctx.automations.get(t.routineId)?.name ?? null) : null,
    bot: boundBot(ctx, t.bot),
    pending: t.hash === "",
    issuedAt: t.issuedAt ?? null,
    ...(t.claim ? { claim: t.claim } : {}),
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
      const threads = await messages().threadsByChannel(file.tokens)
      return {
        features: ctx.runtime.botInfo && ctx.runtime.deliverToBot ? ["bot"] : [],
        address: publicAddress(file.address),
        tokens: file.tokens.map((t) => tokenView(t, ctx, now, threads.get(t) ?? [])),
      }
    },
  },
  {
    name: "inbox.botRows",
    async handle(_payload, ctx) {
      return { rows: await botRows(ctx) }
    },
  },
  {
    name: "inbox.tokenAdd",
    async handle(payload, ctx) {
      const name = nameOf(payload)
      const icon = iconOf(payload)
      const id = optionalString(payload, "id")
      if (id !== undefined && !ID.test(id))
        throw new InboxError("id: lowercase letters, digits, - and _, at most 32", "BAD_ID")
      const agent = optionalBoolean(payload, "agent") === true
      const to = optionalString(payload, "to")
      const routineId = to === undefined ? undefined : /^routine:(.+)$/.exec(to)?.[1]
      if (to !== undefined && !routineId) throw new InboxError(`--to must be routine:<id>, got ${to}`, "BAD_TARGET")
      if (routineId && !ctx.automations.get(routineId))
        throw new InboxError(`no routine ${routineId}`, "ROUTINE_NOT_FOUND")
      const botId = optionalString(payload, "bot")
      if (botId !== undefined && (agent || routineId))
        throw new InboxError("a channel goes to one place: --bot, --agent and --to do not mix", "BAD_TARGET")
      const bot = botId === undefined ? undefined : bindingFor(ctx, botId)
      const botTask = optionalString(payload, "botTask")
      if (bot && botTask !== undefined && ctx.runtime.botInfo?.(bot.id)?.taskId !== botTask)
        throw new InboxError("that bot changed since you looked; reload and pick again", "STALE")
      const pending = optionalBoolean(payload, "pending") === true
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
        ...(icon && icon !== "inbox" ? { icon } : {}),
        ...(agent ? { agent: true as const } : {}),
        ...(routineId ? { routineId } : {}),
        ...(bot ? { bot } : {}),
        rate,
        burst,
        ...(daily !== undefined ? { daily } : {}),
        ...(ttl !== undefined ? { expiresAt: new Date(Date.now() + ttl).toISOString() } : {}),
        ...(pending ? { pending } : {}),
      })
      if ("error" in added) {
        if (added.error === "NAME_TAKEN") throw nameTaken(name)
        throw new InboxError(`a channel with id or name ${id} exists; pass another id or revoke it first`, "ID_TAKEN")
      }
      if (added.token === null)
        return {
          id: added.record.id,
          name,
          pending: true,
          claim: added.record.claim,
          bot: boundBot(ctx, bot),
          url: inboxUrl(address),
        }
      return await secretReply(added.record, added.token, ctx)
    },
  },
  {
    name: "inbox.tokenBind",
    async handle(payload, ctx) {
      const ids = (payload as { ids?: unknown }).ids
      if (ids !== undefined && (!Array.isArray(ids) || ids.length === 0 || !ids.every((v) => typeof v === "string")))
        throw new InboxError("ids: a list of channel ids or names", "BAD_ARGS")
      const refs = (ids as string[] | undefined) ?? [requireString(payload, "id")]
      const botId = optionalString(payload, "bot")
      const botTask = optionalString(payload, "botTask")
      const bot = botId ? bindingFor(ctx, botId) : null
      const asBotId = optionalString(payload, "asBot")
      let asBot: InboxBotBinding | undefined
      if (asBotId !== undefined) {
        asBot = bindingFor(ctx, asBotId)
        const me = ctx.runtime.botInfo?.(asBotId)
        if (!botTask || me?.taskId !== botTask || me.paused)
          throw new InboxError("only a bot's own, running session can change its channels", "NOT_YOURS")
        if (bot && bot.id !== asBot.id)
          throw new InboxError("a bot can bind channels only to itself, never to another bot", "NOT_YOURS")
      }
      if (bot && botTask !== undefined && ctx.runtime.botInfo?.(bot.id)?.taskId !== botTask)
        throw new InboxError("that bot changed since you looked; reload and pick again", "STALE")
      const expect = expectOf(payload)
      if (expect && refs.length !== 1) throw new InboxError("expect goes with one channel", "BAD_ARGS")
      const bound = await inboxStore().bindTokens(refs, bot, {
        ...(expect ? { expect } : {}),
        ...(asBot ? { asBot } : {}),
      })
      if ("error" in bound) {
        const why = {
          NOT_FOUND: `no channel ${bound.ref}`,
          AMBIGUOUS: `more than one channel is called ${bound.ref}; use an id: ${"ids" in bound ? bound.ids.join(", ") : ""}`,
          NOT_NOTIFY: `${bound.ref} starts an agent or a routine; only a notify-only channel can go to a bot`,
          EXPIRED: `${bound.ref} has expired; make a new one`,
          STALE: "this channel changed since you looked; reload and try again",
          NOT_YOURS: `${bound.ref} goes to another bot; only the owner can take it off that bot`,
        }[bound.error]
        throw new InboxError(why, bound.error === "NOT_FOUND" ? "TOKEN_NOT_FOUND" : bound.error)
      }
      const named = (t: InboxToken) => ({ id: t.id, name: t.name })
      return {
        id: refs.length === 1 ? (bound.changed[0] ?? bound.unchanged[0])?.id : undefined,
        bot: boundBot(ctx, bot ?? undefined),
        changed: bound.changed.map(named),
        unchanged: bound.unchanged.map(named),
      }
    },
  },
  INBOX_EDIT_HANDLER,
  {
    name: "inbox.tokenIssue",
    async handle(payload, ctx) {
      const claim = optionalString(payload, "claim")
      const pending = optionalBoolean(payload, "pending") === true
      const expect = expectOf(payload)
      const botTask = optionalString(payload, "botTask")
      if (claim !== undefined && botTask === undefined)
        throw new InboxError("a claim names the bot chat it was pressed in", "BAD_ARGS")
      const issued = await inboxStore().issueToken(requireString(payload, "id"), {
        ...(claim !== undefined ? { claim } : {}),
        pending,
        ...(expect ? { expect } : {}),
        ...(botTask !== undefined
          ? {
              botReady: (bot: InboxBotBinding) => {
                const view = boundBot(ctx, bot)
                return view?.ready === true && view.taskId === botTask
              },
            }
          : {}),
      })
      if ("error" in issued)
        throw issued.error === "NOT_FOUND"
          ? new InboxError("no such channel", "TOKEN_NOT_FOUND")
          : issued.error === "EXPIRED"
            ? new InboxError("this channel has expired; make a new one", "EXPIRED")
            : issued.error === "STALE"
              ? new InboxError("this channel or its bot changed since you looked; reload and try again", "STALE")
              : new InboxError(
                  "this token was already handed out, or the channel changed; it is not handed out again",
                  "ALREADY_CLAIMED",
                )
      return await secretReply(issued.record, issued.token, ctx)
    },
  },
  {
    name: "inbox.tokenRevoke",
    async handle(payload) {
      const settle = (t: InboxToken, all: readonly InboxToken[]) => messages().settleLegacy(t, all)
      return { revoked: await inboxStore().revokeToken(requireString(payload, "id"), settle) }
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
        Date.now(),
        (bot) => !!ctx.runtime.deliverToBot && boundBot(ctx, bot)?.ready === true,
      )
      if (!verdict.ok) return { status: verdict.status, reason: verdict.reason }
      const name = verdict.token.name
      const bot = verdict.token.bot
      if (bot && ctx.runtime.deliverToBot) {
        const images = await saveImages(verdict.images)
        const marker = `[Rove inbox ${verdict.token.id} ${randomUUID()}]`
        const text = images.length ? `${verdict.text}\n\nPictures sent with it: ${images.join(", ")}` : verdict.text
        try {
          await ctx.runtime.deliverToBot(ctx.daemon.socketPath, bot, botChannelPrompt(marker, name, text), {
            marker,
            tokenId: verdict.token.id,
            sender: name,
            ...(verdict.token.icon ? { icon: verdict.token.icon } : {}),
            text: verdict.text,
            images,
          })
        } catch (err) {
          const gone = (err as { code?: unknown }).code === "BOT_UNAVAILABLE"
          const reason = gone ? "bot_unavailable" : "bot_unreachable"
          logDaemonError("relay-inbox", err)
          await inboxStore().refuseAccepted(verdict.token.id, verdict.at, reason)
          return { status: gone ? 409 : 503, reason }
        }
        return { status: 202, reason: "accepted" }
      }
      const external = { from: fromToken(name), text: verdict.text }
      if (!verdict.agent || !verdict.token.routineId) {
        const taskId = verdict.agent ? await openMessageTask(ctx, name) : await threadTask(ctx, verdict.token)
        const images = await saveImages(verdict.images)
        const channel = { id: verdict.token.id, createdAt: verdict.token.createdAt }
        const icon = verdict.token.icon ? { icon: verdict.token.icon } : {}
        await messages().add({
          id: taskId,
          from: name,
          ...icon,
          channel,
          text: verdict.text,
          ...(images.length ? { images } : {}),
        })
        await ctx.orch.setTitle(taskId, titleNow(name))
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
