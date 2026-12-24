import { ROVE_API_VERSION } from "@sma1lboy/rove-mod-sdk/contract"
import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-mod-sdk/contract"
import { SEND_UNKNOWN, claimSend, noteSend } from "../../infra/sent-once.ts"
import { optionalBoolean, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

function refusal(code: string, message: string, data?: object): ApiEnvelope {
  return { apiVersion: ROVE_API_VERSION, ok: false, error: { code, message, ...data } }
}

function isParamValue(value: unknown): boolean {
  if (typeof value === "string" || typeof value === "boolean") return true
  if (typeof value === "number") return Number.isFinite(value)
  return Array.isArray(value) && value.every((v) => typeof v === "string")
}

let invoking = 0
const ONCE_MS = 10 * 60_000
const ONCE_MAX = 500
const onceRuns = new Map<string, { readonly at: number; readonly envelope: Promise<ApiEnvelope> }>()

export function runOnce(
  once: string | undefined,
  run: () => Promise<ApiEnvelope>,
  now = Date.now(),
  kept = false,
  again = false,
): Promise<ApiEnvelope> {
  if (!once) return run()
  for (const [key, entry] of onceRuns) if (now - entry.at > ONCE_MS || onceRuns.size >= ONCE_MAX) onceRuns.delete(key)
  const seen = onceRuns.get(once)
  if (seen) return seen.envelope
  const earlier = kept ? claimSend("daemon", once) : null
  if (earlier || again)
    return Promise.resolve((earlier?.result as ApiEnvelope) ?? refusal("UNCONFIRMED", SEND_UNKNOWN, { spent: true }))
  const envelope = run()
  onceRuns.set(once, { at: now, envelope })
  const forget = () => {
    onceRuns.delete(once)
    if (kept) noteSend("daemon", once, null)
  }
  envelope.then((e) => {
    if (!e.ok) forget()
    else if (kept) noteSend("daemon", once, { result: e })
  }, forget)
  return envelope
}

export function invokingVerbs(): number {
  return invoking
}

export const API_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "api.invoke",
    blocking: true,
    async handle(payload, ctx) {
      const verb = requireString(payload, "verb")
      const raw = payload.params ?? {}
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return refusal("BAD_FLAG", "params must be an object keyed by flag name")
      }
      const params = raw as Record<string, unknown>
      const bad = Object.entries(params).find(([, value]) => !isParamValue(value))
      if (bad) return refusal("BAD_FLAG", `param ${bad[0]} must be a string, number, boolean or string list`)
      const invokeApi = ctx.runtime.invokeApi?.bind(ctx.runtime)
      if (!invokeApi) return refusal("RPC_ERROR", "this daemon cannot run verbs")
      const once = optionalString(payload, "once")
      const streams = payload.progress === true && once === undefined
      const run = async (): Promise<ApiEnvelope> => {
        invoking++
        try {
          return await invokeApi(verb, params as ApiParams, ctx.daemon.socketPath, {
            machine: optionalString(payload, "machine"),
            forwarded: optionalBoolean(payload, "forwarded"),
            from: optionalString(payload, "from"),
            cursorImages: optionalBoolean(payload, "cursorImages"),
            once,
            ...(ctx.gone ? { signal: ctx.gone } : {}),
            ...(ctx.progress && streams ? { progress: ctx.progress } : {}),
          })
        } finally {
          invoking--
        }
      }
      return runOnce(once, run, Date.now(), verb === "send", payload.again === true)
    },
  },
]
