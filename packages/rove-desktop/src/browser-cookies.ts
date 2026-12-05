import { execFile } from "node:child_process"
import { createDecipheriv, createHash, pbkdf2Sync } from "node:crypto"
import {
  type Dirent,
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"
import type {
  ChromeCookieErrorCode,
  ChromeCookieImportResult,
  ChromeProfileInfo,
  ChromeProfilesResult,
} from "./browser-protocol"

const WEBKIT_OFFSET_SEC = 11_644_473_600
const WEBKIT_OFFSET_BIGINT = 11_644_473_600n
const CHROME_SALT = "saltysalt"
const CHROME_AES_IV = Buffer.alloc(16, 0x20)
const PROFILE_ID_RE = /^(?:Default|Profile [^\0/\\]+)$/
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/
const HOSTNAME_RE = /^[a-z0-9.-]+$/
const PUBLIC_TWO_LABEL = new Set(
  "co.uk org.uk ac.uk gov.uk com.cn net.cn org.cn gov.cn com.hk com.tw co.jp ne.jp or.jp com.au net.au org.au com.br co.kr co.nz co.in com.sg".split(
    " ",
  ),
)
const SAME_SITE = ["no_restriction", "lax", "strict"] as const

export class ChromeCookieError extends Error {
  constructor(
    readonly code: ChromeCookieErrorCode,
    message: string,
  ) {
    super(message)
    this.name = "ChromeCookieError"
  }
}

export interface ElectronCookieDetails {
  url: string
  name: string
  value: string
  domain?: string
  path?: string
  secure?: boolean
  httpOnly?: boolean
  expirationDate?: number
  sameSite?: "unspecified" | "no_restriction" | "lax" | "strict"
}
export interface CookieStoreTarget {
  set(details: ElectronCookieDetails): Promise<void>
}
export interface CookieImportSummary {
  readonly imported: number
  readonly skipped: number
  readonly domains: readonly string[]
}
export interface KeychainExecResult {
  readonly stdout: string
  readonly stderr: string
  readonly code: number | null
}
export type CommandRunner = (cmd: string, args: readonly string[], timeoutMs: number) => Promise<KeychainExecResult>
export interface ChromeLocationOptions {
  readonly platform?: NodeJS.Platform
  readonly homeDir?: string
  readonly userDataDir?: string
}
export interface ImportChromeCookiesOptions extends ChromeLocationOptions {
  readonly profileId: string
  readonly domains: string | readonly string[]
  readonly cookieStore: CookieStoreTarget
  readonly runCommand?: CommandRunner
  readonly nowMs?: number
}
interface ChromeCookieRow {
  readonly host_key: string
  readonly name: string
  readonly value: string
  readonly encrypted_value: Uint8Array | Buffer | null
  readonly path: string
  readonly expires_utc: number | bigint | string | null
  readonly is_secure: number
  readonly is_httponly: number
  readonly samesite: number
}
interface ReadOnlySqliteDb {
  prepare(sql: string): { all(...params: unknown[]): unknown[] }
  close(): void
}
interface NodeSqliteModule {
  DatabaseSync: new (path: string, opts?: { readOnly?: boolean }) => ReadOnlySqliteDb
}

function defaultRunCommand(cmd: string, args: readonly string[], timeoutMs: number): Promise<KeychainExecResult> {
  return new Promise((done) => {
    execFile(cmd, [...args], { encoding: "utf8", timeout: timeoutMs }, (err, stdout, stderr) => {
      if (!err) return done({ stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), code: 0 })
      const code = typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : null
      done({ stdout: String(stdout ?? ""), stderr: String(stderr || err.message || ""), code })
    })
  })
}

const isPermError = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null)?.code
  return code === "EACCES" || code === "EPERM"
}

const toBuffer = (raw: Uint8Array | Buffer): Buffer =>
  Buffer.isBuffer(raw) ? raw : Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)

const toFailure = (
  err: unknown,
): { readonly ok: false; readonly code: ChromeCookieErrorCode; readonly message: string } =>
  err instanceof ChromeCookieError
    ? { ok: false, code: err.code, message: err.message }
    : { ok: false, code: "IMPORT_FAILED", message: err instanceof Error ? err.message : String(err) }

export function chromeUserDataDir(opts?: ChromeLocationOptions): string {
  const platform = opts?.platform ?? process.platform
  if (platform !== "darwin" && platform !== "linux") {
    throw new ChromeCookieError("UNSUPPORTED_PLATFORM", `Chrome cookie import is not supported on ${platform}`)
  }
  if (opts?.userDataDir) return opts.userDataDir
  const home = opts?.homeDir ?? homedir()
  return platform === "darwin"
    ? join(home, "Library", "Application Support", "Google", "Chrome")
    : join(home, ".config", "google-chrome")
}

export function parseLocalStateProfiles(raw: string): {
  readonly names: Readonly<Record<string, string>>
  readonly lastUsed?: string
} {
  try {
    const parsed = JSON.parse(raw) as {
      profile?: { last_used?: unknown; info_cache?: Record<string, Record<string, unknown>> }
    }
    const names: Record<string, string> = {}
    for (const [id, entry] of Object.entries(parsed.profile?.info_cache ?? {})) {
      if (!entry || typeof entry !== "object") continue
      const label = [entry.name, entry.shortcut_name, entry.gaia_name].find(
        (v): v is string => typeof v === "string" && v.trim().length > 0,
      )
      if (label) names[id] = label.trim()
    }
    const lastUsed = typeof parsed.profile?.last_used === "string" ? parsed.profile.last_used : undefined
    return { names, ...(lastUsed ? { lastUsed } : {}) }
  } catch {
    return { names: {} }
  }
}

function findProfileCookiesFile(profilePath: string): string | null {
  for (const rel of ["Cookies", join("Network", "Cookies")]) {
    const candidate = join(profilePath, rel)
    if (existsSync(candidate)) return candidate
  }
  return null
}

function profileSortRank(id: string, lastUsed?: string): number {
  if (lastUsed && id === lastUsed) return -2
  if (id === "Default") return -1
  const match = /^Profile (\d+)$/.exec(id)
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER
}

export function discoverChromeProfiles(opts?: ChromeLocationOptions): ChromeProfileInfo[] {
  const dir = chromeUserDataDir(opts)
  if (!existsSync(dir)) throw new ChromeCookieError("CHROME_NOT_FOUND", `Chrome directory not found at ${dir}`)
  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch (err) {
    throw new ChromeCookieError(
      isPermError(err) ? "PERMISSION_DENIED" : "CHROME_NOT_FOUND",
      err instanceof Error ? err.message : String(err),
    )
  }

  let localState: { readonly names: Readonly<Record<string, string>>; readonly lastUsed?: string } = { names: {} }
  const localStatePath = join(dir, "Local State")
  if (existsSync(localStatePath)) {
    try {
      localState = parseLocalStateProfiles(readFileSync(localStatePath, "utf8"))
    } catch (err) {
      if (isPermError(err)) throw new ChromeCookieError("PERMISSION_DENIED", "Permission denied reading Local State")
    }
  }

  const found: ChromeProfileInfo[] = []
  for (const entry of entries) {
    const id = String(entry.name)
    if (entry.isDirectory() && PROFILE_ID_RE.test(id) && findProfileCookiesFile(join(dir, id))) {
      found.push({ id, name: localState.names[id] ?? id })
    }
  }
  found.sort((a, b) => {
    const diff = profileSortRank(a.id, localState.lastUsed) - profileSortRank(b.id, localState.lastUsed)
    return diff !== 0 ? diff : a.id.localeCompare(b.id)
  })
  if (found.length === 0) throw new ChromeCookieError("CHROME_NOT_FOUND", "No Chrome profiles with cookies were found")
  return found
}

export function listChromeProfilesSafe(opts?: ChromeLocationOptions): ChromeProfilesResult {
  try {
    return { ok: true, profiles: discoverChromeProfiles(opts) }
  } catch (err) {
    return toFailure(err)
  }
}

export function normalizeDomainInput(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  let host = trimmed
  if (/^https?:\/\//i.test(host)) {
    try {
      host = new URL(host).hostname
    } catch {
      return null
    }
  } else {
    host = host.split(/[/?#]/)[0] ?? ""
    host = host.startsWith("[") ? host.slice(1, Math.max(1, host.indexOf("]"))) : (host.split(":")[0] ?? "")
  }
  const clean = host.toLowerCase().replace(/^\.+/, "").replace(/\.+$/, "")
  if (!clean || clean.includes("..")) return null
  return HOSTNAME_RE.test(clean) || clean.includes(":") ? clean : null
}

export function normalizeTargetDomains(input: string | readonly string[]): string[] {
  const tokens = typeof input === "string" ? input.split(/[\s,;]+/) : input.flatMap((s) => s.split(/[\s,;]+/))
  const seen = new Set<string>()
  for (const token of tokens) {
    const domain = normalizeDomainInput(token)
    if (domain) seen.add(domain)
  }
  return [...seen]
}

const isIpAddress = (host: string): boolean => IPV4_RE.test(host) || host.includes(":")

export function cookieDomainMatches(hostKey: string, targets: readonly string[]): boolean {
  const cookieHost = hostKey.trim().toLowerCase().replace(/^\.+/, "").replace(/\.+$/, "")
  if (!cookieHost) return false
  for (const target of targets) {
    if (cookieHost === target) return true
    if (
      !isIpAddress(target) &&
      !isIpAddress(cookieHost) &&
      cookieHost.includes(".") &&
      !PUBLIC_TWO_LABEL.has(cookieHost) &&
      target.endsWith(`.${cookieHost}`)
    ) {
      return true
    }
  }
  return false
}

export function chromeTimeToUnixSeconds(expiresUtc: number | bigint | string | null | undefined): number | undefined {
  if (expiresUtc === null || expiresUtc === undefined) return undefined
  if (typeof expiresUtc === "string") {
    try {
      return expiresUtc.trim() ? chromeTimeToUnixSeconds(BigInt(expiresUtc.trim())) : undefined
    } catch {
      return undefined
    }
  }
  if (typeof expiresUtc === "bigint") {
    if (expiresUtc <= 0n) return undefined
    const seconds = Number(expiresUtc / 1_000_000n - WEBKIT_OFFSET_BIGINT)
    return Number.isFinite(seconds) ? Math.max(0, seconds) : undefined
  }
  return Number.isFinite(expiresUtc) && expiresUtc > 0
    ? Math.max(0, Math.floor(expiresUtc / 1_000_000 - WEBKIT_OFFSET_SEC))
    : undefined
}

export function deriveChromeKey(password: string, platform: NodeJS.Platform = process.platform): Buffer {
  return pbkdf2Sync(password, CHROME_SALT, platform === "darwin" ? 1003 : 1, 16, "sha1")
}

export function decryptChromeCookieValue(encrypted: Uint8Array | Buffer, key: Buffer, hostKey?: string): string | null {
  const buf = toBuffer(encrypted)
  if (buf.length < 3) return null
  const prefix = buf.subarray(0, 3).toString("ascii")
  if (prefix !== "v10" && prefix !== "v11") return null
  const ciphertext = buf.subarray(3)
  if (ciphertext.length === 0 || ciphertext.length % 16 !== 0) return null
  try {
    const decipher = createDecipheriv("aes-128-cbc", key, CHROME_AES_IV)
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
    if (hostKey && decrypted.length >= 32) {
      const hostHash = createHash("sha256").update(hostKey).digest()
      if (decrypted.subarray(0, 32).equals(hostHash)) return decrypted.subarray(32).toString("utf8")
    }
    return decrypted.toString("utf8")
  } catch {
    return null
  }
}

async function readMacKeychainPassword(runCommand: CommandRunner): Promise<string> {
  const res = await runCommand(
    "security",
    ["find-generic-password", "-w", "-s", "Chrome Safe Storage", "-a", "Chrome"],
    60_000,
  )
  if (res.code === 0) return res.stdout.replace(/\r?\n$/, "")
  const errText = res.stderr.trim()
  if (res.code === 128 || res.code === 36 || res.code === 51 || /cancel|denied|not allowed/i.test(errText)) {
    throw new ChromeCookieError("KEYCHAIN_DENIED", "macOS Keychain access was cancelled or denied")
  }
  if (res.code === 44 || /could not be found/i.test(errText)) {
    throw new ChromeCookieError("KEYCHAIN_NOT_FOUND", "Chrome Safe Storage item was not found in macOS Keychain")
  }
  throw new ChromeCookieError("KEYCHAIN_ERROR", errText || "Failed to read Chrome Safe Storage from macOS Keychain")
}

async function readLinuxV11Password(runCommand: CommandRunner): Promise<string | null> {
  const res = await runCommand("secret-tool", ["lookup", "application", "chrome"], 10_000)
  const value = res.code === 0 ? res.stdout.replace(/\r?\n$/, "") : ""
  return value.length > 0 ? value : null
}

function readCookiesSnapshot(cookiesPath: string): ChromeCookieRow[] {
  const tempDir = mkdtempSync(join(tmpdir(), "rove-chrome-cookies-"))
  let db: ReadOnlySqliteDb | null = null
  try {
    chmodSync(tempDir, 0o700)
    const tempDb = join(tempDir, "Cookies")
    try {
      copyFileSync(cookiesPath, tempDb)
    } catch (err) {
      throw new ChromeCookieError(
        isPermError(err) ? "PERMISSION_DENIED" : "PROFILE_NOT_FOUND",
        err instanceof Error ? err.message : String(err),
      )
    }
    for (const suffix of ["-wal", "-shm"]) {
      if (!existsSync(`${cookiesPath}${suffix}`)) continue
      try {
        copyFileSync(`${cookiesPath}${suffix}`, `${tempDb}${suffix}`)
      } catch {}
    }
    const mod = process.getBuiltinModule?.("node:sqlite") as NodeSqliteModule | undefined
    if (!mod?.DatabaseSync) throw new ChromeCookieError("SQLITE_ERROR", "SQLite reader is unavailable")
    try {
      db = new mod.DatabaseSync(tempDb, { readOnly: true })
      return db
        .prepare(
          "SELECT host_key, name, value, encrypted_value, path, CAST(expires_utc AS TEXT) AS expires_utc, is_secure, is_httponly, samesite FROM cookies",
        )
        .all() as ChromeCookieRow[]
    } catch (err) {
      if (err instanceof ChromeCookieError) throw err
      throw new ChromeCookieError("SQLITE_ERROR", err instanceof Error ? err.message : String(err))
    }
  } finally {
    try {
      db?.close()
    } catch {}
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {}
  }
}

function resolveProfileCookiesPath(userDataDir: string, profileId: string): string {
  const base = resolve(userDataDir)
  const profileDir = resolve(base, profileId)
  if (!PROFILE_ID_RE.test(profileId) || profileId.includes("..") || !profileDir.startsWith(`${base}${sep}`)) {
    throw new ChromeCookieError("PROFILE_NOT_FOUND", `Invalid Chrome profile "${profileId}"`)
  }
  const cookiesPath = findProfileCookiesFile(profileDir)
  if (!cookiesPath) throw new ChromeCookieError("PROFILE_NOT_FOUND", `No Cookies store found for "${profileId}"`)
  return cookiesPath
}

const encryptedPrefix = (raw: Uint8Array | Buffer | null): string | null =>
  raw && raw.length >= 3 ? toBuffer(raw).subarray(0, 3).toString("ascii") : null

function toCookieDetails(row: ChromeCookieRow, value: string, expirationDate?: number): ElectronCookieDetails {
  const hostOnly = !row.host_key.startsWith(".")
  const cleanHost = row.host_key.replace(/^\.+/, "")
  const cookiePath = row.path?.startsWith("/") ? row.path : "/"
  const sameSite = SAME_SITE[row.samesite] ?? "unspecified"
  const secure =
    Boolean(row.is_secure) ||
    sameSite === "no_restriction" ||
    row.name.startsWith("__Secure-") ||
    row.name.startsWith("__Host-")
  return {
    url: `${secure ? "https" : "http"}://${cleanHost}${cookiePath}`,
    name: row.name,
    value,
    ...(hostOnly ? {} : { domain: row.host_key }),
    path: cookiePath,
    secure,
    httpOnly: Boolean(row.is_httponly),
    sameSite,
    ...(expirationDate !== undefined ? { expirationDate } : {}),
  }
}

export async function importChromeCookies(opts: ImportChromeCookiesOptions): Promise<CookieImportSummary> {
  const platform = opts.platform ?? process.platform
  const userDataDir = chromeUserDataDir({ platform, homeDir: opts.homeDir, userDataDir: opts.userDataDir })
  const targets = normalizeTargetDomains(opts.domains)
  if (targets.length === 0) throw new ChromeCookieError("INVALID_DOMAIN", "Enter at least one valid domain")
  if (!existsSync(userDataDir)) throw new ChromeCookieError("CHROME_NOT_FOUND", `Chrome not found at ${userDataDir}`)

  const rows = readCookiesSnapshot(resolveProfileCookiesPath(userDataDir, opts.profileId))
  const nowSeconds = Math.floor((opts.nowMs ?? Date.now()) / 1000)
  const candidates: Array<{ readonly row: ChromeCookieRow; readonly expirationDate?: number }> = []
  let skipped = 0
  for (const row of rows) {
    if (!row.host_key || !row.name || !cookieDomainMatches(row.host_key, targets)) continue
    const expirationDate = chromeTimeToUnixSeconds(row.expires_utc)
    if (expirationDate !== undefined && expirationDate <= nowSeconds) {
      skipped++
      continue
    }
    candidates.push({ row, expirationDate })
  }
  if (candidates.length === 0) return { imported: 0, skipped, domains: [] }

  const runCommand = opts.runCommand ?? defaultRunCommand
  let v10Key: Buffer | null = null
  let v11Key: Buffer | null | undefined
  if (candidates.some(({ row }) => !row.value && encryptedPrefix(row.encrypted_value) === "v10")) {
    const password = platform === "darwin" ? await readMacKeychainPassword(runCommand) : "peanuts"
    v10Key = deriveChromeKey(password, platform)
  }

  const importedDomains = new Set<string>()
  let imported = 0
  for (const { row, expirationDate } of candidates) {
    let cookieValue: string | null = null
    if (typeof row.value === "string" && row.value.length > 0) {
      cookieValue = row.value
    } else if (!row.encrypted_value || row.encrypted_value.length === 0) {
      cookieValue = ""
    } else {
      const prefix = encryptedPrefix(row.encrypted_value)
      if (prefix === "v10" && v10Key) {
        cookieValue = decryptChromeCookieValue(row.encrypted_value, v10Key, row.host_key)
      } else if (prefix === "v11" && platform === "linux") {
        if (v11Key === undefined) {
          const secret = await readLinuxV11Password(runCommand)
          v11Key = secret ? deriveChromeKey(secret, "linux") : null
        }
        if (v11Key) cookieValue = decryptChromeCookieValue(row.encrypted_value, v11Key, row.host_key)
      }
    }
    if (cookieValue === null) {
      skipped++
      continue
    }
    try {
      await opts.cookieStore.set(toCookieDetails(row, cookieValue, expirationDate))
      imported++
      importedDomains.add(row.host_key.replace(/^\.+/, "").toLowerCase())
    } catch {
      skipped++
    }
  }
  return { imported, skipped, domains: [...importedDomains].sort() }
}

export async function importChromeCookiesSafe(opts: ImportChromeCookiesOptions): Promise<ChromeCookieImportResult> {
  try {
    return { ok: true, ...(await importChromeCookies(opts)) }
  } catch (err) {
    return toFailure(err)
  }
}
