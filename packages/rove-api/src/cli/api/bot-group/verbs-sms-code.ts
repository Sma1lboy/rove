import {
  SMS_CODES_KEY,
  SMS_WINDOW_MS,
  type SmsBlocked,
  messagesDb,
  newestMessage,
  smsBlocked,
  smsCode,
} from "@sma1lboy/rove-core/bots/home/sms-code.ts"
import { getPersistedBool, setPersistedBool } from "@sma1lboy/rove-core/state/store.ts"
import type { Gate } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../verbs/types.ts"
import { selfBot, selfDeps } from "./group-self.ts"

const WHY: Record<SmsBlocked, string> = {
  unsupported: "text messages can be read only on a Mac",
  "no-messages": "Messages has never been set up on this Mac",
  "no-permission": `macOS does not let Rove read Messages: the owner can allow it in System Settings, Privacy & Security, Full Disk Access, for the app Rove runs in (${process.execPath} when it runs in the background)`,
}
const POLL_MS = 1_000
export const smsDeps = { path: (): string => messagesDb(), platform: process.platform as string }
const WAIT_MAX = 120

async function allowed(ctx: VerbContext): Promise<void> {
  if (getPersistedBool(SMS_CODES_KEY, false)) return
  const refuse = (why: string) =>
    new ApiError(`the owner has not allowed reading codes from Messages: ${why}`, "SMS_NEEDS_OWNER_OK", {
      hint: "raise a gate with the options `always`, `once` and `self` as the accounts skill in your home says, wait for the answer, then pass --gate g-N",
    })
  const id = ctx.args.str("gate")
  if (!id) throw refuse("pass --gate g-N")
  const self = await selfDeps.self(ctx)
  const { gates } = await daemonOf(ctx).request<{ gates: Gate[] }>("gate.list", { status: "answered" })
  const gate = gates.find((g) => g.id === id)
  if (!gate?.answer || gate.taskId !== self?.taskId) throw refuse(`${id} is not an answered gate of yours`)
  if (gate.answer.by === "cli") throw refuse(`${id} was answered from a shell, not by the owner in Rove`)
  if (gate.answer.option === "always") return setPersistedBool(SMS_CODES_KEY, true)
  if (gate.answer.option !== "once") throw refuse(`the owner answered ${id} with something else`)
  if (Date.now() - Date.parse(gate.answer.at) > SMS_WINDOW_MS) throw refuse(`${id} was for one code, a while ago`)
}

async function run(ctx: VerbContext): Promise<unknown> {
  await selfBot(ctx)
  if ((await selfDeps.self(ctx))?.group)
    throw new ApiError("codes are taken only in your private chat with the owner, not in a group", "NOT_A_BOT")
  const blocked = smsBlocked(smsDeps.path(), smsDeps.platform)
  const since = ctx.args.str("since")
  if (since === undefined) {
    if (blocked) return { ready: false, reason: blocked, why: WHY[blocked] }
    const newest = await newestMessage(smsDeps.path())
    return {
      ready: true,
      allowed: getPersistedBool(SMS_CODES_KEY, false),
      since: new Date().toISOString(),
      newest: newest?.at ?? null,
      ...(newest?.old === false ? {} : { stale: true }),
    }
  }
  if (blocked) throw new ApiError(WHY[blocked], "SMS_UNREADABLE")
  const from = Date.parse(since)
  if (!Number.isFinite(from) || Date.now() - from > SMS_WINDOW_MS)
    throw new ApiError("--since takes the `since` this verb returned less than 10 minutes ago", "BAD_FLAG")
  await allowed(ctx)
  const end = Date.now() + Math.min(ctx.args.int("wait") ?? 60, WAIT_MAX) * 1000
  for (;;) {
    const code = await smsCode(from, ctx.args.str("from"), smsDeps.path())
    if (code) return code
    if (Date.now() >= end) throw new ApiError("no text message with a code has arrived since then", "SMS_NO_CODE")
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

export const SMS_CODE_VERB: VerbSpec = {
  name: "sms-code",
  brief: "Take the sign-in code that just arrived in Messages.",
  group: "read",
  summary:
    "Take the sign-in code of a text message that just arrived in Messages on this Mac, for a sign-up or sign-in the owner asked you for. Without --since it only checks: { ready, reason, why } or { ready, allowed, since, newest, stale }, where `stale` means texts seem not to reach this Mac. Run that before you ask a site for a code, then again with the `since` it returned. Returns { code, sender, at } and nothing else of the message. Needs the owner's setting or an answered --gate. Only from a bot's own session.",
  flags: [
    { name: "since", type: "string", placeholder: "TIME", description: "The `since` the check returned." },
    { name: "from", type: "string", placeholder: "NAME", description: "The service, when several codes arrive." },
    { name: "wait", type: "int", placeholder: "SECONDS", description: "How long to wait, at most 120 (default 60)." },
    { name: "gate", type: "string", placeholder: "g-N", description: "The gate the owner answered." },
  ],
  handler: run,
}
