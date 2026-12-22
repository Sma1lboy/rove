import { ROVE_API_VERSION } from "@sma1lboy/rove-mod-sdk/contract"
import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-mod-sdk/contract"
import { optionalBoolean, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

function refusal(code: string, message: string): ApiEnvelope {
  return { apiVersion: ROVE_API_VERSION, ok: false, error: { code, message } }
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
): Promise<ApiEnvelope> {
  if (!once) return run()
  for (const [key, entry] of onceRuns) if (now - entry.at > ONCE_MS || onceRuns.size >= ONCE_MAX) onceRuns.delete(key)
  const seen = onceRuns.get(once)
  if (seen) return seen.envelope
  const envelope = run()
  onceRuns.set(once, { at: now, envelope })
  envelope.then(
    (e) => e.ok || onceRuns.delete(once),
    () => onceRuns.delete(once),
  )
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
      return runOnce(optionalString(payload, "once"), async () => {
        invoking++
        try {
          return await invokeApi(verb, params as ApiParams, ctx.daemon.socketPath, {
            machine: optionalString(payload, "machine"),
            forwarded: optionalBoolean(payload, "forwarded"),
            from: optionalString(payload, "from"),
            cursorImages: optionalBoolean(payload, "cursorImages"),
          })
        } finally {
          invoking--
        }
      })
    },
  },
]
