import { createHash, randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../../compat-env.ts"
import { serialized, writeJsonAtomic } from "../../infra/json-file.ts"
import { salvageUnreadable } from "../store-salvage.ts"
import { decryptEnvelope, readEnvelope } from "./relay-inbox-envelope.ts"

export { encryptEnvelope } from "./relay-inbox-envelope.ts"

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
const MAX_SKEW_MS = 5 * 60_000
const RECENT_KEPT = 20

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

interface InboxFile {
  version: 1
  address: InboxAddress | null
  tokens: InboxToken[]
  nonces: Record<string, number>
  stamp?: number
}

function laterStamp(file: InboxFile, now: number): string {
  file.stamp = Math.max(now, (file.stamp ?? 0) + 1)
  return new Date(file.stamp).toISOString()
}

export type InboxVerdict =
  | { ok: true; token: InboxToken; text: string; agent: boolean; images: readonly InboxImage[]; at: number }
  | { ok: false; status: 401 | 409 | 413 | 429; reason: string; token?: InboxToken }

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

const newSecret = (): string => `rvi_${randomBytes(24).toString("base64url")}`

const hourOf = (ms: number): string => String(Math.floor(ms / 3_600_000))

function record(token: InboxToken, now: number, accepted: boolean, reason: string): void {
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

type Settle = (t: InboxToken, all: readonly InboxToken[]) => Promise<void>

const resolve = (tokens: readonly InboxToken[], ref: string): InboxToken[] =>
  tokens.some((t) => t.id === ref) ? tokens.filter((t) => t.id === ref) : tokens.filter((t) => t.name === ref)
const plainIcon = (icon: string | null | undefined): string | null => (icon && icon !== "inbox" ? icon : null)

const taken = (tokens: readonly InboxToken[], ref: string, self?: InboxToken): boolean =>
  tokens.some((t) => t !== self && (t.id === ref || t.name === ref))

function withId(t: InboxToken): InboxToken {
  return t.id ? t : { ...t, id: t.name }
}

export interface InboxTokenView {
  readonly createdAt: string
  readonly bot: InboxBotBinding | null
  readonly issuedAt?: string | null
}

const same = (a: InboxBotBinding | null | undefined, b: InboxBotBinding | null | undefined): boolean =>
  (a?.id ?? null) === (b?.id ?? null) && (a?.createdAt ?? null) === (b?.createdAt ?? null)

const seenAs = (t: InboxToken, view: InboxTokenView): boolean =>
  t.createdAt === view.createdAt &&
  same(t.bot, view.bot) &&
  (view.issuedAt === undefined || (t.issuedAt ?? null) === view.issuedAt)

export class RelayInboxStore {
  #file: InboxFile = { version: 1, address: null, tokens: [], nonces: {} }
  #loaded = false

  constructor(readonly path: string) {}

  async #load(): Promise<InboxFile> {
    if (this.#loaded) return this.#file
    try {
      const raw = JSON.parse(await readFile(this.path, "utf8")) as Partial<InboxFile>
      this.#file = {
        version: 1,
        address: raw.address ?? null,
        tokens: Array.isArray(raw.tokens) ? raw.tokens.map(withId) : [],
        nonces: raw.nonces && typeof raw.nonces === "object" ? raw.nonces : {},
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") salvageUnreadable(this.path, "relay-inbox-load", err)
    }
    this.#loaded = true
    return this.#file
  }

  #save(): Promise<void> {
    return writeJsonAtomic(this.path, this.#file, { mode: 0o600 })
  }

  async read(): Promise<InboxFile> {
    return await this.#load()
  }

  ensureAddress(server = DEFAULT_INBOX_SERVER): Promise<InboxAddress> {
    return serialized(this.path, async () => {
      const file = await this.#load()
      if (!file.address) {
        file.address = await newInboxAddress(server)
        await this.#save()
      }
      return file.address
    })
  }

  rotate(server?: string): Promise<InboxAddress> {
    return serialized(this.path, async () => {
      const file = await this.#load()
      file.address = await newInboxAddress(server ?? file.address?.server ?? DEFAULT_INBOX_SERVER)
      await this.#save()
      return file.address
    })
  }

  addToken(input: {
    id?: string
    name: string
    icon?: string
    agent?: true
    routineId?: string
    bot?: InboxBotBinding
    rate: number
    burst: number
    daily?: number
    expiresAt?: string
    pending?: boolean
  }): Promise<{ token: string | null; record: InboxToken } | { error: "ID_TAKEN" | "NAME_TAKEN" }> {
    return serialized(this.path, async () => {
      const file = await this.#load()
      if (input.id !== undefined && taken(file.tokens, input.id)) return { error: "ID_TAKEN" as const }
      if (taken(file.tokens, input.name)) return { error: "NAME_TAKEN" as const }
      let id = input.id
      while (id === undefined || taken(file.tokens, id)) id = `ch-${randomBytes(5).toString("hex")}`
      const { pending, ...fields } = { ...input, id }
      const token = pending ? null : newSecret()
      const now = Date.now()
      const at = laterStamp(file, now)
      const rec: InboxToken = {
        ...fields,
        hash: token ? tokenHash(token) : "",
        ...(token ? { issuedAt: at } : { claim: randomBytes(12).toString("base64url") }),
        createdAt: at,
        bucket: { tokens: input.burst, at: now },
        day: { date: "", count: 0 },
        hours: {},
        recent: [],
      }
      file.tokens.push(rec)
      await this.#save()
      return { token, record: rec }
    })
  }

  bindTokens(
    refs: readonly string[],
    bot: InboxBotBinding | null,
    only: { readonly expect?: InboxTokenView; readonly asBot?: InboxBotBinding } = {},
    now = Date.now(),
  ): Promise<
    | { changed: InboxToken[]; unchanged: InboxToken[] }
    | { error: "NOT_FOUND" | "NOT_NOTIFY" | "EXPIRED" | "STALE" | "NOT_YOURS"; ref: string }
    | { error: "AMBIGUOUS"; ref: string; ids: string[] }
  > {
    return serialized(this.path, async () => {
      const tokens = (await this.#load()).tokens
      const picked: InboxToken[] = []
      for (const ref of refs) {
        const hits = resolve(tokens, ref)
        const [hit] = hits
        if (!hit) return { error: "NOT_FOUND" as const, ref }
        if (hits.length > 1) return { error: "AMBIGUOUS" as const, ref, ids: hits.map((t) => t.id) }
        if (!picked.includes(hit)) picked.push(hit)
      }
      for (const token of picked) {
        const ref = token.id
        if (token.agent || token.routineId) return { error: "NOT_NOTIFY" as const, ref }
        if (only.expect && !seenAs(token, only.expect)) return { error: "STALE" as const, ref }
        if (bot && !same(token.bot, bot) && token.expiresAt && Date.parse(token.expiresAt) <= now)
          return { error: "EXPIRED" as const, ref }
        if (only.asBot && !bot && token.bot && !same(token.bot, only.asBot)) return { error: "NOT_YOURS" as const, ref }
      }
      const changed = picked.filter((t) => !same(t.bot, bot))
      for (const token of changed) {
        token.claim = undefined
        token.bot = bot ?? undefined
      }
      if (changed.length > 0) await this.#save()
      return { changed, unchanged: picked.filter((t) => !changed.includes(t)) }
    })
  }

  issueToken(
    id: string,
    only: {
      readonly claim?: string
      readonly pending?: boolean
      readonly expect?: InboxTokenView
      readonly botReady?: (bot: InboxBotBinding) => boolean
    } = {},
    now = Date.now(),
  ): Promise<{ token: string; record: InboxToken } | { error: "NOT_FOUND" | "CLAIMED" | "EXPIRED" | "STALE" }> {
    return serialized(this.path, async () => {
      const file = await this.#load()
      const record = file.tokens.find((t) => t.id === id)
      if (!record) return { error: "NOT_FOUND" as const }
      if (record.expiresAt && Date.parse(record.expiresAt) <= now) return { error: "EXPIRED" as const }
      if ((only.claim !== undefined || only.pending) && record.hash !== "") return { error: "CLAIMED" as const }
      if (only.claim !== undefined && record.claim !== only.claim) return { error: "CLAIMED" as const }
      if (only.expect && !seenAs(record, only.expect)) return { error: "STALE" as const }
      if (only.botReady && (!record.bot || !only.botReady(record.bot))) return { error: "STALE" as const }
      const token = newSecret()
      record.hash = tokenHash(token)
      record.issuedAt = laterStamp(file, now)
      record.claim = undefined
      await this.#save()
      return { token, record }
    })
  }

  editToken(
    ref: string,
    edit: { readonly name?: string; readonly icon?: string | null },
    expect: { readonly createdAt?: string; readonly name?: string; readonly icon?: string | null } = {},
    settle: Settle = async () => {},
  ): Promise<{ record: InboxToken } | { error: "NOT_FOUND" | "AMBIGUOUS" | "STALE" | "NAME_TAKEN" }> {
    return serialized(this.path, async () => {
      const file = await this.#load()
      const [record, other] = resolve(file.tokens, ref)
      if (!record || other) return { error: record ? ("AMBIGUOUS" as const) : ("NOT_FOUND" as const) }
      const seen = { createdAt: record.createdAt, name: record.name, ...expect }
      if (seen.createdAt !== record.createdAt || seen.name !== record.name) return { error: "STALE" as const }
      if ("icon" in expect && plainIcon(expect.icon) !== plainIcon(record.icon)) return { error: "STALE" as const }
      const name = edit.name ?? record.name
      if (name !== record.name && taken(file.tokens, name, record)) return { error: "NAME_TAKEN" as const }
      const { icon: _, ...rest } = record
      const icon = edit.icon === undefined ? record.icon : (edit.icon ?? undefined)
      const next: InboxToken = {
        ...rest,
        ...(icon ? { icon } : {}),
        name,
        ...(name !== record.name ? { renamed: true } : {}),
      }
      if (next.name === record.name && next.icon === record.icon) return { record }
      if (name !== record.name) await settle(record, file.tokens)
      const tokens = file.tokens.map((t) => (t === record ? next : t))
      await writeJsonAtomic(this.path, { ...file, tokens }, { mode: 0o600 })
      file.tokens = tokens
      return { record: next }
    })
  }

  refuseAccepted(id: string, at: number, reason: string): Promise<void> {
    return serialized(this.path, async () => {
      const token = (await this.#load()).tokens.find((t) => t.id === id)
      const hit = token?.recent.find((r) => r.at === new Date(at).toISOString() && r.accepted)
      if (!token || !hit) return
      const counts = token.hours[hourOf(at)]
      if (counts && counts[0] > 0) {
        counts[0] -= 1
        counts[1] += 1
      }
      token.recent = token.recent.map((r) => (r === hit ? { ...r, accepted: false, reason } : r))
      await this.#save()
    })
  }

  revokeToken(id: string, settle: Settle = async () => {}): Promise<boolean> {
    return serialized(this.path, async () => {
      const file = await this.#load()
      const gone = file.tokens.find((t) => t.id === id)
      if (!gone) return false
      await settle(gone, file.tokens)
      file.tokens = file.tokens.filter((t) => t !== gone)
      await this.#save()
      return true
    })
  }

  deliver(
    body: Uint8Array,
    routineReady: (id: string) => boolean,
    now = Date.now(),
    botReady: (bot: InboxBotBinding) => boolean = () => false,
  ): Promise<InboxVerdict> {
    return serialized(this.path, async () => {
      const file = await this.#load()
      if (!file.address) return { ok: false as const, status: 401 as const, reason: "no_inbox" }
      let envelope: ReturnType<typeof readEnvelope>
      try {
        envelope = readEnvelope(await decryptEnvelope(file.address.identity, body))
      } catch {
        envelope = null
      }
      if (!envelope) return { ok: false as const, status: 401 as const, reason: "undecryptable" }
      const hash = tokenHash(envelope.token)
      const token = file.tokens.find((t) => t.hash !== "" && t.hash === hash)
      if (!token) return { ok: false as const, status: 401 as const, reason: "unknown_token" }
      const asked = envelope.kind ?? (token.routineId ? "agent" : "notify")
      const agent = asked === "agent" && (token.agent === true || token.routineId !== undefined)
      const verdict =
        agent && token.routineId && !routineReady(token.routineId)
          ? ({ ok: false, status: 409, reason: "routine_unavailable", token } as const)
          : token.bot && !botReady(token.bot)
            ? ({ ok: false, status: 409, reason: "bot_unavailable", token } as const)
            : this.#check(token, envelope, agent, now)
      record(token, now, verdict.ok, verdict.ok ? (token.bot ? "sent_to_bot" : "accepted") : verdict.reason)
      await this.#save()
      return verdict
    })
  }

  #check(
    token: InboxToken,
    env: NonNullable<ReturnType<typeof readEnvelope>>,
    agent: boolean,
    now: number,
  ): InboxVerdict {
    const refuse = (status: 401 | 409 | 413 | 429, reason: string): InboxVerdict => ({
      ok: false,
      status,
      reason,
      token,
    })
    if (token.expiresAt && Date.parse(token.expiresAt) <= now) return refuse(401, "expired")
    if (Math.abs(now - env.ts * 1000) > MAX_SKEW_MS) return refuse(401, "stale_ts")
    const nonces = this.#file.nonces
    for (const [n, until] of Object.entries(nonces)) if (!(until > now)) delete nonces[n]
    const nonceKey = `${token.hash}:${env.nonce}`
    if (nonceKey in nonces) return refuse(401, "replayed_nonce")
    if (env.text.length > INBOX_TEXT_MAX_CHARS) return refuse(413, "too_large")
    const images = env.images.map((data) => (typeof data === "string" ? inboxImage(data) : null))
    if (images.length > INBOX_MAX_IMAGES || images.includes(null)) return refuse(413, "bad_image")
    const hour = hourOf(now)
    const imageBytes =
      (token.imageHour?.hour === hour ? token.imageHour.bytes : 0) +
      images.reduce((sum, image) => sum + Math.floor(((image?.data.length ?? 0) * 3) / 4), 0)
    if (images.length > 0 && imageBytes > INBOX_IMAGE_BYTES_PER_HOUR) return refuse(429, "image_budget")
    const refill = ((now - token.bucket.at) / 1000) * token.rate
    const tokens = Math.min(token.burst, token.bucket.tokens + refill)
    if (tokens < 1) {
      token.bucket = { tokens, at: now }
      return refuse(429, "rate_limited")
    }
    const date = new Date(now).toISOString().slice(0, 10)
    const count = token.day.date === date ? token.day.count : 0
    if (token.daily !== undefined && count >= token.daily) return refuse(429, "daily_limit")
    token.bucket = { tokens: tokens - 1, at: now }
    token.day = { date, count: count + 1 }
    nonces[nonceKey] = now + 2 * MAX_SKEW_MS
    if (images.length > 0) token.imageHour = { hour, bytes: imageBytes }
    return { ok: true, token, text: env.text, agent, images: images as InboxImage[], at: now }
  }
}
