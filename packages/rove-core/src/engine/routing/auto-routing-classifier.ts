import { resolveSecret } from "@sma1lboy/rove-core/state/integrations/secrets.ts"
import { getPersistedValue } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { type TierVerdict, readJevAnswer, readPlainAnswer } from "./tier-answer.ts"
import type { TierRubric } from "./tier-rubric-types.ts"
import { DEFAULT_TIER_RUBRIC } from "./tier-rubric.generated.ts"

export const JEV_ENDPOINT = "https://api.typesafe.ai/v1/systemone"

export const PROMPT_LIMIT = 1200

const DEFAULT_THRESHOLD = 0.5
const DEFAULT_TIMEOUT_MS = 4000
const DEFAULT_MODEL = "jev-latest"
const DEFAULT_KEY_ENV = "TYPESAFE_API_KEY"

export type ClassifierMode =
  | { readonly kind: "off" }
  | { readonly kind: "jev" }
  | { readonly kind: "url"; readonly url: string }
  | { readonly kind: "refused"; readonly why: string }

export interface ClassifierConfig {
  readonly mode: ClassifierMode
  readonly threshold: number
  readonly timeoutMs: number
  readonly model: string
  readonly keyEnv?: string
}

export type Getter = (key: string) => unknown

function stringAt(get: Getter, key: string): string | undefined {
  const raw = get(key)
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined
}

function numberAt(get: Getter, key: string, fallback: number, min: number, max: number): number {
  const raw = get(key)
  if (typeof raw === "string" && !raw.trim()) return fallback
  const n = typeof raw === "number" ? raw : Number(typeof raw === "string" ? raw : Number.NaN)
  if (!Number.isFinite(n) || n < min || n > max) return fallback
  return n
}

function isLoopback(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase()
  return host === "localhost" || host.endsWith(".localhost") || host === "::1" || /^127\.\d+\.\d+\.\d+$/.test(host)
}

function endpointMode(raw: string): ClassifierMode {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { kind: "off" }
  }
  if (url.protocol === "https:") return { kind: "url", url: raw }
  if (url.protocol !== "http:") return { kind: "off" }
  if (isLoopback(url.hostname)) return { kind: "url", url: raw }
  return {
    kind: "refused",
    why: `http:// is only accepted for a loopback address; use https:// for ${url.hostname}`,
  }
}

export function readClassifierConfig(get: Getter = getPersistedValue): ClassifierConfig {
  const raw = stringAt(get, "autoRouting.classifier") ?? "off"
  const mode: ClassifierMode = raw === "jev" ? { kind: "jev" } : raw === "off" ? { kind: "off" } : endpointMode(raw)
  const keyEnv =
    mode.kind === "jev"
      ? (stringAt(get, "autoRouting.classifierKeyEnv") ?? DEFAULT_KEY_ENV)
      : stringAt(get, "autoRouting.classifierCustomKeyEnv")
  return {
    mode,
    threshold: numberAt(get, "autoRouting.classifierThreshold", DEFAULT_THRESHOLD, 0, 1),
    timeoutMs: numberAt(get, "autoRouting.classifierTimeoutMs", DEFAULT_TIMEOUT_MS, 200, 60_000),
    model: stringAt(get, "autoRouting.classifierModel") ?? DEFAULT_MODEL,
    ...(keyEnv ? { keyEnv } : {}),
  }
}

export type DeclineReason = "off" | "blank" | "no-key" | "low-confidence" | "refused" | "failed"

export type ClassifyOutcome =
  | { readonly kind: "picked"; readonly verdict: TierVerdict }
  | { readonly kind: "declined"; readonly reason: DeclineReason; readonly detail?: string }

export interface ClassifyDeps {
  readonly fetch?: typeof globalThis.fetch
  readonly env?: NodeJS.ProcessEnv
  readonly rubric?: TierRubric
  readonly readSecret?: (name: string, env: NodeJS.ProcessEnv) => string | undefined
}

const declined = (reason: DeclineReason, detail?: string): ClassifyOutcome => ({
  kind: "declined",
  reason,
  ...(detail ? { detail } : {}),
})

export async function classifyTier(
  text: string,
  config: ClassifierConfig,
  deps: ClassifyDeps = {},
): Promise<ClassifyOutcome> {
  if (config.mode.kind === "off") return declined("off")
  if (config.mode.kind === "refused") return declined("refused", config.mode.why)
  const prompt = text.trim().slice(0, PROMPT_LIMIT)
  if (!prompt) return declined("blank")

  const env = deps.env ?? process.env
  const key = config.keyEnv ? (deps.readSecret ?? resolveSecret)(config.keyEnv, env) : undefined
  if (config.mode.kind === "jev" && !key) {
    return declined("no-key", `no ${config.keyEnv} in the environment or ~/.rove/secrets.json`)
  }

  const doFetch = deps.fetch ?? globalThis.fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.timeoutMs)
  try {
    const request =
      config.mode.kind === "jev"
        ? { url: JEV_ENDPOINT, body: jevRequest(prompt, config.model, deps.rubric ?? DEFAULT_TIER_RUBRIC) }
        : { url: config.mode.url, body: { text: prompt } }
    const res = await doFetch(request.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify(request.body),
      signal: controller.signal,
      redirect: "error",
    })
    if (!res.ok) return declined("failed", describeHttpFailure(res))
    const payload: unknown = await res.json()
    const verdict = config.mode.kind === "jev" ? readJevAnswer(payload) : readPlainAnswer(payload)
    if (!verdict.ok) return declined("failed", verdict.why)
    if (verdict.value.confidence < config.threshold) {
      return declined("low-confidence", `${verdict.value.tier} at ${verdict.value.confidence.toFixed(2)}`)
    }
    return { kind: "picked", verdict: verdict.value }
  } catch (err) {
    const why =
      err instanceof Error && err.name === "AbortError" ? `timed out after ${config.timeoutMs}ms` : String(err)
    return declined("failed", why)
  } finally {
    clearTimeout(timer)
  }
}

function describeHttpFailure(res: { status: number; headers?: Headers }): string {
  const status = `HTTP ${res.status}`
  if (res.status !== 429) return status
  const after = res.headers?.get?.("retry-after")
  const when = after ? `, retry-after ${after}` : ""
  return `${status} — upstream pool rate limit, not necessarily your quota${when}`
}

export function jevRequest(prompt: string, model: string, rubric: TierRubric): Record<string, unknown> {
  return {
    model,
    state: {
      task_text: prompt,
      labelled_examples: rubric.examples.map((e) => ({ task: e.task, tier: e.tier })),
    },
    questions: {
      verdict: {
        type: "choice",
        criteria: rubric.criteria,
        instructions: { role: rubric.role, criterion: rubric.criterion },
      },
    },
  }
}

export type { TierVerdict }
