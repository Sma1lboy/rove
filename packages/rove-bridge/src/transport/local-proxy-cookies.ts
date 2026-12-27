import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

interface StoredCookie {
  readonly name: string
  readonly value: string
  readonly path: string
  readonly expiresAt: number | null
  readonly httpOnly: boolean
}

const MAX_COOKIES_PER_BUCKET = 128

function defaultCookiePath(requestPath: string): string {
  if (!requestPath.startsWith("/")) return "/"
  const slash = requestPath.lastIndexOf("/")
  return slash <= 0 ? "/" : requestPath.slice(0, slash)
}

function pathMatches(requestPath: string, cookiePath: string): boolean {
  if (requestPath === cookiePath) return true
  if (cookiePath.endsWith("/")) return requestPath.startsWith(cookiePath)
  return requestPath.startsWith(`${cookiePath}/`)
}

export function parseSetCookie(header: string, requestPath: string, now = Date.now()): StoredCookie | null {
  const parts = header.split(";")
  const first = parts[0]?.trim() ?? ""
  const eq = first.indexOf("=")
  if (eq <= 0) return null
  const name = first.slice(0, eq).trim()
  const value = first.slice(eq + 1).trim()
  if (!name) return null
  let path = defaultCookiePath(requestPath)
  let expiresAt: number | null = null
  let hasMaxAge = false
  let httpOnly = false
  for (let i = 1; i < parts.length; i++) {
    const raw = parts[i]?.trim() ?? ""
    if (!raw) continue
    const sep = raw.indexOf("=")
    const attr = (sep === -1 ? raw : raw.slice(0, sep)).trim().toLowerCase()
    const val = sep === -1 ? "" : raw.slice(sep + 1).trim()
    if (attr === "httponly") {
      httpOnly = true
    } else if (attr === "path" && val.startsWith("/")) {
      path = val
    } else if (attr === "max-age") {
      const secs = Number.parseInt(val, 10)
      if (Number.isFinite(secs)) {
        hasMaxAge = true
        expiresAt = secs <= 0 ? now - 1 : now + secs * 1000
      }
    } else if (attr === "expires" && !hasMaxAge) {
      const parsed = Date.parse(val)
      if (!Number.isNaN(parsed)) expiresAt = parsed
    }
  }
  return { name, value, path, expiresAt, httpOnly }
}

export function stripClientSetCookie(header: string): string | null {
  const parts = header.split(";")
  const first = parts[0]?.trim() ?? ""
  if (!first || first.indexOf("=") <= 0) return null
  const kept = [first]
  let hasPath = false
  for (let i = 1; i < parts.length; i++) {
    const raw = parts[i]?.trim() ?? ""
    if (!raw) continue
    const sep = raw.indexOf("=")
    const attr = (sep === -1 ? raw : raw.slice(0, sep)).trim().toLowerCase()
    if (attr === "httponly") return null
    if (attr === "domain" || attr === "secure") continue
    if (attr === "path") {
      kept.push("Path=/")
      hasPath = true
      continue
    }
    kept.push(raw)
  }
  if (!hasPath) kept.push("Path=/")
  return kept.join("; ")
}

function parseClientCookies(header: string | null | undefined): Map<string, string> {
  const out = new Map<string, string>()
  if (!header) return out
  for (const part of header.split(";")) {
    const trimmed = part.trim()
    const eq = trimmed.indexOf("=")
    if (eq <= 0) continue
    const name = trimmed.slice(0, eq).trim()
    if (name) out.set(name, trimmed.slice(eq + 1).trim())
  }
  return out
}

function validStoredCookie(raw: unknown): raw is StoredCookie {
  if (!raw || typeof raw !== "object") return false
  const c = raw as Record<string, unknown>
  return (
    typeof c.name === "string" &&
    c.name.length > 0 &&
    typeof c.value === "string" &&
    typeof c.path === "string" &&
    c.path.startsWith("/") &&
    (c.expiresAt === null || (typeof c.expiresAt === "number" && Number.isFinite(c.expiresAt))) &&
    typeof c.httpOnly === "boolean"
  )
}

export class LocalCookieJar {
  private readonly buckets = new Map<string, Map<string, StoredCookie>>()
  private changes = 0

  constructor(
    private readonly persistPath?: string,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.load()
  }

  private key(credential: string, place: number): string {
    return `${credential}\0${place}`
  }

  private load(): void {
    if (!this.persistPath || !existsSync(this.persistPath)) return
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.persistPath, "utf8"))
    } catch {
      return
    }
    if (!raw || typeof raw !== "object" || !("buckets" in raw) || typeof raw.buckets !== "object" || !raw.buckets) {
      return
    }
    const t = this.now()
    for (const [k, list] of Object.entries(raw.buckets as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      const jar = new Map<string, StoredCookie>()
      for (const item of list) {
        if (!validStoredCookie(item)) continue
        if (item.expiresAt !== null && item.expiresAt <= t) continue
        jar.set(`${item.name}\0${item.path}`, item)
      }
      if (jar.size > 0) this.buckets.set(k, jar)
    }
  }

  private save(): void {
    this.changes++
    if (!this.persistPath) return
    const serialized: Record<string, StoredCookie[]> = {}
    for (const [k, jar] of this.buckets) {
      if (jar.size > 0) serialized[k] = [...jar.values()]
    }
    try {
      mkdirSync(dirname(this.persistPath), { recursive: true, mode: 0o700 })
      const tmp = `${this.persistPath}.${process.pid}.tmp`
      writeFileSync(tmp, `${JSON.stringify({ version: 1, buckets: serialized }, null, 2)}\n`, { mode: 0o600 })
      chmodSync(tmp, 0o600)
      renameSync(tmp, this.persistPath)
    } catch {}
  }

  store(credential: string, place: number, setCookies: readonly string[], requestPath: string, now = this.now()): void {
    if (setCookies.length === 0) return
    const k = this.key(credential, place)
    let jar = this.buckets.get(k)
    if (!jar) {
      jar = new Map()
      this.buckets.set(k, jar)
    }
    let changed = false
    for (const raw of setCookies) {
      const parsed = parseSetCookie(raw, requestPath, now)
      if (!parsed) continue
      const entryKey = `${parsed.name}\0${parsed.path}`
      if (parsed.expiresAt !== null && parsed.expiresAt <= now) {
        if (jar.delete(entryKey)) changed = true
        continue
      }
      jar.delete(entryKey)
      jar.set(entryKey, parsed)
      changed = true
      while (jar.size > MAX_COOKIES_PER_BUCKET) {
        const oldest = jar.keys().next().value
        if (oldest === undefined) break
        jar.delete(oldest)
      }
    }
    if (jar.size === 0) this.buckets.delete(k)
    if (changed) this.save()
  }

  revision(): string {
    return `${this.now().toString(36)}-${this.changes}`
  }

  storeFromPage(credential: string, place: number, written: string, requestPath: string): void {
    if (/\p{Cc}/u.test(written)) return
    const cookie = Buffer.from(written, "utf8").toString("latin1")
    const parsed = parseSetCookie(cookie, requestPath, this.now())
    if (!parsed) return
    const held = this.buckets.get(this.key(credential, place))?.values() ?? []
    if ([...held].some((c) => c.httpOnly && c.name === parsed.name)) return
    this.store(credential, place, [cookie.replace(/;\s*httponly\s*(?=;|$)/gi, "")], requestPath)
  }

  pageCookies(credential: string, place: number, requestPath: string): string {
    const shown = this.matching(credential, place, requestPath, this.now()).filter((c) => !c.httpOnly)
    return Buffer.from(shown.map((c) => `${c.name}=${c.value}`).join("; "), "latin1").toString("utf8")
  }

  private matching(credential: string, place: number, requestPath: string, now: number): StoredCookie[] {
    const k = this.key(credential, place)
    const jar = this.buckets.get(k)
    if (!jar) return []
    const matched: StoredCookie[] = []
    let expired = false
    for (const [entryKey, cookie] of jar) {
      if (cookie.expiresAt !== null && cookie.expiresAt <= now) {
        jar.delete(entryKey)
        expired = true
        continue
      }
      if (pathMatches(requestPath, cookie.path)) matched.push(cookie)
    }
    if (jar.size === 0) this.buckets.delete(k)
    if (expired) this.save()
    return matched.sort((a, b) => b.path.length - a.path.length)
  }

  headerFor(
    credential: string,
    place: number,
    requestPath: string,
    clientCookieHeader?: string | null,
    now = this.now(),
  ): string | null {
    const merged = new Map<string, string>()
    const matched = this.matching(credential, place, requestPath, now)
    const httpOnlyNames = new Set<string>()
    for (const c of matched) {
      if (!merged.has(c.name)) {
        merged.set(c.name, c.value)
        if (c.httpOnly) httpOnlyNames.add(c.name)
      }
    }
    for (const [name, value] of parseClientCookies(clientCookieHeader)) {
      if (!httpOnlyNames.has(name)) merged.set(name, value)
    }
    if (merged.size === 0) return null
    return [...merged.entries()].map(([name, value]) => `${name}=${value}`).join("; ")
  }

  clearCredential(credential: string): void {
    const prefix = `${credential}\0`
    let changed = false
    for (const k of [...this.buckets.keys()]) {
      if (k.startsWith(prefix)) {
        this.buckets.delete(k)
        changed = true
      }
    }
    if (changed) this.save()
  }

  clearAll(): void {
    if (this.buckets.size === 0) return
    this.buckets.clear()
    this.save()
  }
}
