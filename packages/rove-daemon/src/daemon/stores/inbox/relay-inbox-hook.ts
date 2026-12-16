import { createHash, randomBytes } from "node:crypto"

export type HookMode = "json" | "github"

export interface InboxHook {
  readonly keyHash: string
  readonly mode: HookMode
  readonly secret?: string
  readonly since: string
  readonly seen: readonly string[]
}

export interface HookTarget {
  readonly id: string
  readonly createdAt: string
  readonly keyHash: string
  readonly hook: InboxHook
}

export const HANDING_OFF = "handing_off"
export const HOOK_HARD_LIMIT_MS = 5 * 60_000

export const hookConfigValid = (hook: InboxHook): boolean =>
  hook.mode === "json" ||
  (hook.mode === "github" && typeof hook.secret === "string" && /^[0-9a-f]{64}$/.test(hook.secret))

export interface HookHeaders {
  readonly contentType?: string
  readonly event?: string
  readonly delivery?: string
  readonly signature?: string
}

export const HOOK_KEY = /^[A-Za-z0-9_-]{43}$/
export const HOOK_SEEN_KEPT = 200
export const HOOK_BODY_MAX = 1024 * 1024
export const HOOK_HEADER_MAX = 256
const GITHUB_EVENT = /^[a-z_]{1,64}$/
const GITHUB_DELIVERY = /^[A-Za-z0-9-]{1,64}$/
const JSON_TYPE = /^application\/(?:json|[a-z0-9.+-]+\+json)\s*(?:;.*)?$/i

export const newHookKey = (): string => randomBytes(32).toString("base64url")
export const newHookSecret = (): string => randomBytes(32).toString("hex")
export const hookKeyHash = (key: string): string => createHash("sha256").update(key).digest("hex")

export function hookUrl(address: { readonly server: string; readonly id: string }, key: string): string {
  return `${address.server.replace(/\/+$/, "")}/in/${address.id}/h/${key}`
}

export function newHook(mode: HookMode, now: number): { hook: InboxHook; key: string; secret?: string } {
  const key = newHookKey()
  const secret = mode === "github" ? newHookSecret() : undefined
  const hook: InboxHook = {
    keyHash: hookKeyHash(key),
    mode,
    ...(secret ? { secret } : {}),
    since: new Date(now).toISOString(),
    seen: [],
  }
  return { hook, key, ...(secret ? { secret } : {}) }
}

export function readHookHeaders(raw: unknown): HookHeaders | null {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== "object") return null
  const out: Record<string, string> = {}
  for (const name of ["contentType", "event", "delivery", "signature"] as const) {
    const value = (raw as Record<string, unknown>)[name]
    if (value === undefined || value === null) continue
    if (typeof value !== "string" || value.length > HOOK_HEADER_MAX) return null
    out[name] = value
  }
  return out
}

export const isJsonType = (contentType: string | undefined): boolean => !!contentType && JSON_TYPE.test(contentType)

export const githubHeadersValid = (h: HookHeaders): boolean =>
  !!h.event && GITHUB_EVENT.test(h.event) && !!h.delivery && GITHUB_DELIVERY.test(h.delivery)

export const seenAfter = (seen: readonly string[], delivery: string): string[] =>
  [...seen.filter((d) => d !== delivery), delivery].slice(-HOOK_SEEN_KEPT)
