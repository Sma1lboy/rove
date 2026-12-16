import {
  WEBHOOK_BODY_PROMPT_MAX_CHARS,
  readWebhookEvent,
  webhookSignatureValid,
} from "../../automations/automation-webhook.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import {
  HOOK_BODY_MAX,
  HOOK_HARD_LIMIT_MS,
  HOOK_KEY,
  type HookHeaders,
  type HookMode,
  type HookTarget,
  type InboxHook,
  githubHeadersValid,
  hookKeyHash,
  hookUrl,
  isJsonType,
  readHookHeaders,
} from "../../stores/inbox/relay-inbox-hook.ts"
import { inboxUrl } from "../../stores/inbox/relay-inbox.ts"
import { optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { InboxError, inboxStore } from "./handlers-inbox-edit.ts"
import { boundBot, routeAccepted } from "./inbox-route.ts"

const HANDOFF_BUDGET_MS = 8_000

type Answer = { status: number; reason: string }

export const webhookView = (hook: InboxHook | undefined) => (hook ? { mode: hook.mode, since: hook.since } : null)

export async function webhookSecrets(key: string, secret: string | undefined) {
  const address = await inboxStore().ensureAddress()
  return {
    webhookUrl: hookUrl(address, key),
    ...(secret ? { webhookSecret: secret } : {}),
    inboxUrl: inboxUrl(address),
  }
}

export function hookModeOf(payload: Record<string, unknown>, key = "mode"): HookMode | undefined {
  const mode = optionalString(payload, key)
  if (mode === undefined) return undefined
  if (mode !== "json" && mode !== "github") throw new InboxError(`${key}: json or github`, "BAD_ARGS")
  return mode
}

function expectOf(payload: Record<string, unknown>): { createdAt: string; since: string | null } | undefined {
  const raw = payload.expect as { createdAt?: unknown; since?: unknown } | undefined
  if (raw === undefined) return undefined
  if (typeof raw?.createdAt !== "string" || !(raw.since === null || typeof raw.since === "string"))
    throw new InboxError("expect: {createdAt, since: time | null}", "BAD_ARGS")
  return { createdAt: raw.createdAt, since: raw.since }
}

const EDIT_ERRORS = {
  NOT_FOUND: ["no such channel", "TOKEN_NOT_FOUND"],
  AMBIGUOUS: ["more than one channel has that name; use its id", "AMBIGUOUS"],
  STALE: ["this channel changed since you looked; reload and try again", "STALE"],
  PENDING: ["this channel is still waiting for its bot to take its token", "PENDING"],
  EXPIRED: ["this channel has expired; make a new one", "EXPIRED"],
  HOOK_ON: ["its webhook is already on; rotate it or turn it off first", "HOOK_ON"],
  HOOK_OFF: ["its webhook is off; turn it on first", "HOOK_OFF"],
} as const

function pretty(json: unknown): string {
  const text = JSON.stringify(json, null, 2)
  return text.length > WEBHOOK_BODY_PROMPT_MAX_CHARS
    ? `${text.slice(0, WEBHOOK_BODY_PROMPT_MAX_CHARS)}\n… (cut at ${WEBHOOK_BODY_PROMPT_MAX_CHARS} characters)`
    : text
}

function settleLater(run: Promise<Answer>, finish: (a: Answer) => Promise<void>): Promise<Answer | null> {
  let done = false
  const once = (a: Answer) => {
    if (done) return Promise.resolve()
    done = true
    return finish(a).catch((err: unknown) =>
      logDaemonError(
        "relay-inbox-hook",
        new Error(`webhook handoff failed (${err instanceof Error ? err.name : "error"})`),
      ),
    )
  }
  const hard = setTimeout(() => void once({ status: 503, reason: "handoff_never_finished" }), HOOK_HARD_LIMIT_MS)
  hard.unref?.()
  const settled = run.then(async (a) => {
    clearTimeout(hard)
    await once(a)
    return a
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  const budget = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), HANDOFF_BUDGET_MS)
  })
  return Promise.race([settled, budget]).finally(() => clearTimeout(timer))
}

function messageOf(target: HookTarget, headers: HookHeaders, body: Buffer): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(body)
    const json = pretty(JSON.parse(text))
    return target.hook.mode === "github" ? `${readWebhookEvent(headers.event, text).summary}\n\n${json}` : json
  } catch {
    return null
  }
}

async function hook(payload: Record<string, unknown>, ctx: DaemonHandlerContext): Promise<Answer> {
  const key = optionalString(payload, "key") ?? ""
  if (!HOOK_KEY.test(key)) return { status: 404, reason: "not_found" }
  const raw = optionalString(payload, "body") ?? ""
  if (raw.length > Math.ceil(HOOK_BODY_MAX / 3) * 4 + 4) return { status: 413, reason: "too_large" }
  const body = Buffer.from(raw, "base64")
  if (body.byteLength > HOOK_BODY_MAX) return { status: 413, reason: "too_large" }
  const headers = readHookHeaders(payload.headers)
  if (!headers) return { status: 400, reason: "bad_headers" }
  const target = await inboxStore().hookTarget(hookKeyHash(key))
  if (!target) return { status: 404, reason: "not_found" }
  const refuse = async (status: number, reason: string): Promise<Answer> => {
    await inboxStore().refuseHook(target, Date.now(), reason)
    return { status, reason }
  }
  if (!isJsonType(headers.contentType)) return refuse(415, "not_json")
  const github = target.hook.mode === "github"
  if (github) {
    if (!webhookSignatureValid(target.hook.secret as string, body, headers.signature))
      return refuse(401, "bad_signature")
    if (!githubHeadersValid(headers)) return refuse(400, "bad_github_headers")
    if (headers.event === "ping") return { status: 200, reason: "pong" }
  }
  const message = messageOf(target, headers, body)
  if (message === null) return refuse(400, "bad_json")
  const delivery = github ? headers.delivery : undefined
  const admit = await inboxStore().admitHook(target, delivery, {
    routine: (id) => ctx.automations.get(id)?.enabled === true,
    bot: (bot) => !!ctx.runtime.deliverToBot && boundBot(ctx, bot)?.ready === true,
  })
  if (!admit.ok) return { status: admit.status, reason: admit.reason }
  const run = Promise.resolve()
    .then(() =>
      routeAccepted(
        ctx,
        { token: admit.token, text: message, agent: admit.token.routineId !== undefined, images: [], at: admit.at },
        "webhook",
      ),
    )
    .catch((err: unknown): Answer => {
      logDaemonError(
        "relay-inbox-hook",
        new Error(`webhook handoff failed (${err instanceof Error ? err.name : "error"})`),
      )
      return { status: 503, reason: "not_stored" }
    })
  const answer = await settleLater(run, (a) =>
    inboxStore().finishHook(target, delivery, admit.at, { ok: a.status === 202, reason: a.reason }),
  )
  return answer ?? { status: 503, reason: "still_handing_off" }
}

export const INBOX_HOOK_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "inbox.tokenWebhook",
    async handle(payload) {
      const op = optionalString(payload, "op")
      if (op !== "on" && op !== "rotate" && op !== "off") throw new InboxError("op: on, rotate or off", "BAD_ARGS")
      const edited = await inboxStore().editHook(
        requireString(payload, "id"),
        op,
        hookModeOf(payload),
        expectOf(payload),
      )
      if ("error" in edited) {
        const [message, code] = EDIT_ERRORS[edited.error]
        throw new InboxError(message, code)
      }
      const { record, key, secret } = edited
      return {
        id: record.id,
        name: record.name,
        webhook: webhookView(record.hook),
        ...(key ? await webhookSecrets(key, secret) : {}),
      }
    },
  },
  {
    name: "inbox.hook",
    async handle(payload, ctx) {
      return await hook(payload, ctx)
    },
  },
]
