import { createHash, randomBytes } from "node:crypto"
import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../../compat-env.ts"
import type { InboxHook } from "./relay-inbox-hook.ts"

export const DEFAULT_INBOX_SERVER = "https://relay.sma1lboy.me"
export const INBOX_TEXT_MAX_CHARS = 48_000
export const INBOX_MAX_IMAGES = 4
export const INBOX_IMAGE_BYTES_PER_HOUR = 4 * 1024 * 1024

export interface InboxImage {
  readonly type: string
  readonly data: string
}

const MAGIC: readonly [string, string][] = [
  ["iVBORw0KGgo", "image/png"],
  ["/9j/", "image/jpeg"],
  ["R0lGOD", "image/gif"],
  ["UklGR", "image/webp"],
]

export function inboxImage(data: string): InboxImage | null {
  const type = MAGIC.find(([head]) => data.startsWith(head))?.[1]
  return type && /^[A-Za-z0-9+/]+={0,2}$/.test(data) ? { type, data } : null
}
export const MAX_SKEW_MS = 5 * 60_000
export const RECENT_KEPT = 20

export interface InboxAddress {
  readonly server: string
  readonly id: string
  readonly agentKey: string
  readonly identity: string
  readonly recipient: string
}

export interface InboxDeliveryRecord {
  readonly at: string
  readonly accepted: boolean
  readonly reason: string
}

export interface InboxBotBinding {
  readonly id: string
  readonly createdAt: string
}

export interface InboxToken {
  readonly id: string
  readonly name: string
  readonly renamed?: true
  readonly icon?: string
  readonly hook?: InboxHook
  readonly tokenless?: true
  hash: string
  readonly agent?: true
  readonly routineId?: string
  bot?: InboxBotBinding
  claim?: string
  issuedAt?: string
  readonly rate: number
  readonly burst: number
  readonly daily?: number
  readonly expiresAt?: string
  readonly createdAt: string
  lastUsedAt?: string
  bucket: { tokens: number; at: number }
  day: { date: string; count: number }
  hours: Record<string, [number, number]>
  imageHour?: { hour: string; bytes: number }
  recent: InboxDeliveryRecord[]
}

export function defaultInboxPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "bridge", "inbox.json")
}

export function defaultInboxMessagesPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "bridge", "inbox-messages.json")
}

export function defaultInboxDir(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "inbox")
}

export function defaultInboxImagesDir(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "attachments")
}

export function inboxIdOf(agentKey: string): string {
  return createHash("sha256").update(agentKey).digest().subarray(0, 16).toString("base64url")
}

export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

export function parseRate(text: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\/(s|m|h)$/.exec(text.trim())
  if (!m) return null
  const n = Number(m[1]) / { s: 1, m: 60, h: 3600 }[m[2] as "s" | "m" | "h"]
  return n > 0 ? n : null
}

export function parseDuration(text: string): number | null {
  const m = /^(\d+)(d|h)$/.exec(text.trim())
  return m ? Number(m[1]) * (m[2] === "d" ? 86_400_000 : 3_600_000) : null
}

export async function newInboxAddress(server: string): Promise<InboxAddress> {
  const { generateX25519Identity, identityToRecipient } = await import("age-encryption")
  const identity = await generateX25519Identity()
  const agentKey = randomBytes(32).toString("base64url")
  return { server, id: inboxIdOf(agentKey), agentKey, identity, recipient: await identityToRecipient(identity) }
}

export function inboxUrl(address: Pick<InboxAddress, "server" | "id">): string {
  return `${address.server.replace(/\/+$/, "")}/in/${address.id}`
}

export const newSecret = (): string => `rvi_${randomBytes(24).toString("base64url")}`

export const hourOf = (ms: number): string => String(Math.floor(ms / 3_600_000))

export function record(token: InboxToken, now: number, accepted: boolean, reason: string): void {
  const hour = hourOf(now)
  const counts = token.hours[hour] ?? [0, 0]
  counts[accepted ? 0 : 1] += 1
  token.hours[hour] = counts
  const oldest = Number(hour) - 24
  for (const h of Object.keys(token.hours)) if (Number(h) <= oldest) delete token.hours[h]
  token.recent = [{ at: new Date(now).toISOString(), accepted, reason }, ...token.recent].slice(0, RECENT_KEPT)
  token.lastUsedAt = new Date(now).toISOString()
}

export function last24h(token: Pick<InboxToken, "hours">, now: number): { accepted: number; rejected: number } {
  const oldest = Number(hourOf(now)) - 24
  let accepted = 0
  let rejected = 0
  for (const [h, [ok, no]] of Object.entries(token.hours)) {
    if (Number(h) <= oldest) continue
    accepted += ok
    rejected += no
  }
  return { accepted, rejected }
}

export type Spent = { readonly status: 429; readonly reason: "rate_limited" | "daily_limit" } | null

export function spend(token: InboxToken, now: number): Spent {
  const refill = ((now - token.bucket.at) / 1000) * token.rate
  const tokens = Math.min(token.burst, token.bucket.tokens + refill)
  if (tokens < 1) {
    token.bucket = { tokens, at: now }
    return { status: 429, reason: "rate_limited" }
  }
  const date = new Date(now).toISOString().slice(0, 10)
  const count = token.day.date === date ? token.day.count : 0
  if (token.daily !== undefined && count >= token.daily) return { status: 429, reason: "daily_limit" }
  token.bucket = { tokens: tokens - 1, at: now }
  token.day = { date, count: count + 1 }
  return null
}

export const isPending = (t: Pick<InboxToken, "hash" | "tokenless">): boolean => t.hash === "" && !t.tokenless
