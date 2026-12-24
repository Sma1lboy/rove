import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { BrowserCookieError, type ImportedCookieRecord } from "./browser-cookie-types"
import { chromeTimeToUnixSeconds, decryptChromeCookieValue, readChromiumRecords } from "./browser-cookies-chromium"
import { readFirefoxCookies } from "./browser-cookies-firefox"
import { canReadSafariCookieJar, readSafariCookies } from "./browser-cookies-safari"
import { type CommandRunner, deriveChromeKey } from "./browser-keychain"
import type {
  BrowserCookieClearResult,
  BrowserCookieSummary,
  BrowserCookieSummaryResult,
  BrowserImportSourceId,
  BrowserSourcesResult,
  ChromeCookieErrorCode,
  ChromeCookieImportResult,
  ChromeProfileInfo,
  ChromeProfilesResult,
} from "../browser-protocol"
import { getBrowserSourceDefinition, makeBrowserPathContext } from "./browser-source-defs"
import {
  discoverBrowserSources,
  discoverChromiumProfiles,
  parseLocalStateProfiles,
  resolveCookieFileForSource,
} from "./browser-sources"

export {
  BrowserCookieError as ChromeCookieError,
  BrowserCookieError,
  chromeTimeToUnixSeconds,
  decryptChromeCookieValue,
  deriveChromeKey,
  parseLocalStateProfiles,
}
export type { CommandRunner, KeychainExecResult } from "./browser-keychain"

const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/
const HOSTNAME_RE = /^[a-z0-9.-]+$/
const PUBLIC_TWO_LABEL = new Set(
  "co.uk org.uk ac.uk gov.uk com.cn net.cn org.cn gov.cn com.hk com.tw co.jp ne.jp or.jp com.au net.au org.au com.br co.kr co.nz co.in com.sg".split(
    " ",
  ),
)
const MAX_SUMMARY_DOMAINS = 24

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
  flushStore?(): Promise<void>
  get?(filter: Record<string, unknown>): Promise<readonly { readonly domain?: string }[]>
}

export interface CookieClearSession {
  readonly cookies: CookieStoreTarget
  clearStorageData(options?: { storages?: string[] }): Promise<void>
}

export interface CookieImportSummary {
  readonly imported: number
  readonly skipped: number
  readonly domains: readonly string[]
  readonly totalDomains?: number
}

export interface ChromeLocationOptions {
  readonly platform?: NodeJS.Platform
  readonly homeDir?: string
  readonly userDataDir?: string
  readonly env?: Readonly<Record<string, string | undefined>>
}

export interface ImportChromeCookiesOptions extends ChromeLocationOptions {
  readonly profileId: string
  readonly domains: string | readonly string[]
  readonly cookieStore: CookieStoreTarget
  readonly runCommand?: CommandRunner
  readonly nowMs?: number
}

export interface ImportBrowserCookiesOptions extends ChromeLocationOptions {
  readonly sourceId: BrowserImportSourceId
  readonly profileId: string
  readonly domains?: string | readonly string[]
  readonly cookieStore: CookieStoreTarget
  readonly runCommand?: CommandRunner
  readonly useNativeAddon?: boolean
  readonly nowMs?: number
}

const toFailure = (
  err: unknown,
): { readonly ok: false; readonly code: ChromeCookieErrorCode; readonly message: string } =>
  err instanceof BrowserCookieError
    ? { ok: false, code: err.code, message: err.message }
    : { ok: false, code: "IMPORT_FAILED", message: err instanceof Error ? err.message : String(err) }

export function chromeUserDataDir(opts?: ChromeLocationOptions): string {
  const platform = opts?.platform ?? process.platform
  if (platform !== "darwin" && platform !== "linux") {
    throw new BrowserCookieError("UNSUPPORTED_PLATFORM", `Chrome cookie import is not supported on ${platform}`)
  }
  if (opts?.userDataDir) return opts.userDataDir
  const home = opts?.homeDir ?? homedir()
  return platform === "darwin"
    ? join(home, "Library", "Application Support", "Google", "Chrome")
    : join(home, ".config", "google-chrome")
}

export function discoverChromeProfiles(opts?: ChromeLocationOptions): ChromeProfileInfo[] {
  const dir = chromeUserDataDir(opts)
  const { profiles } = discoverChromiumProfiles(dir)
  if (profiles.length === 0) {
    throw new BrowserCookieError("CHROME_NOT_FOUND", "No Chrome profiles with cookies were found")
  }
  return profiles.map(({ id, name }) => ({ id, name }))
}

export function listChromeProfilesSafe(opts?: ChromeLocationOptions): ChromeProfilesResult {
  try {
    return { ok: true, profiles: discoverChromeProfiles(opts) }
  } catch (err) {
    return toFailure(err)
  }
}

export function listBrowserSourcesSafe(
  opts?: ChromeLocationOptions & { readonly includeCounts?: boolean },
): BrowserSourcesResult {
  try {
    return { ok: true, sources: discoverBrowserSources(opts) }
  } catch (err) {
    return toFailure(err)
  }
}

export function checkSafariFullDiskAccess(opts?: { readonly homeDir?: string }): boolean {
  if (process.platform !== "darwin") return false
  const home = opts?.homeDir ?? homedir()
  const jar = join(
    home,
    "Library",
    "Containers",
    "com.apple.Safari",
    "Data",
    "Library",
    "Cookies",
    "Cookies.binarycookies",
  )
  return canReadSafariCookieJar(jar)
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

function toCookieDetails(record: ImportedCookieRecord): ElectronCookieDetails {
  const hostOnly = !record.hostKey.startsWith(".")
  const cleanHost = record.hostKey.replace(/^\.+/, "")
  const authority =
    cleanHost.includes(":") && !(cleanHost.startsWith("[") && cleanHost.endsWith("]")) ? `[${cleanHost}]` : cleanHost
  const cookiePath = record.path?.startsWith("/") ? record.path : "/"
  const secure =
    record.secure ||
    record.sameSite === "no_restriction" ||
    record.name.startsWith("__Secure-") ||
    record.name.startsWith("__Host-")
  return {
    url: `${secure ? "https" : "http"}://${authority}${cookiePath}`,
    name: record.name,
    value: record.value,
    ...(hostOnly ? {} : { domain: record.hostKey }),
    path: cookiePath,
    secure,
    httpOnly: record.httpOnly,
    sameSite: record.sameSite,
    ...(record.expirationDate !== undefined ? { expirationDate: record.expirationDate } : {}),
  }
}

function hasDomainFilter(raw: string | readonly string[] | undefined): boolean {
  if (raw === undefined) return false
  return typeof raw === "string" ? raw.trim().length > 0 : raw.some((item) => item.trim().length > 0)
}

export async function importBrowserCookies(opts: ImportBrowserCookiesOptions): Promise<CookieImportSummary> {
  const ctx = makeBrowserPathContext(opts)
  const def = getBrowserSourceDefinition(opts.sourceId)
  if (!def) throw new BrowserCookieError("SOURCE_NOT_FOUND", `Unknown browser source "${opts.sourceId}"`)
  if (!def.platforms.includes(ctx.platform)) {
    throw new BrowserCookieError(
      "UNSUPPORTED_PLATFORM",
      `${def.name} cookie import is not supported on ${ctx.platform}`,
    )
  }

  let targets: readonly string[] | null = null
  if (hasDomainFilter(opts.domains)) {
    const normalized = normalizeTargetDomains(opts.domains!)
    if (normalized.length === 0) throw new BrowserCookieError("INVALID_DOMAIN", "Enter at least one valid domain")
    targets = normalized
  }

  const { cookieFile, rootDir } = resolveCookieFileForSource(def, ctx, opts.profileId, opts.userDataDir)
  const nowSeconds = Math.floor((opts.nowMs ?? Date.now()) / 1000)

  let records: ImportedCookieRecord[] = []
  let skipped = 0
  if (def.engine === "chromium") {
    const res = await readChromiumRecords({
      cookieFile,
      rootDir,
      platform: ctx.platform,
      keychainCandidates: def.keychainCandidates ?? [],
      linuxSecretApp: def.linuxSecretApp,
      matchHost: (hostKey) => !targets || cookieDomainMatches(hostKey, targets),
      nowSeconds,
      runCommand: opts.runCommand,
      useNativeAddon: opts.useNativeAddon,
    })
    records = res.records
    skipped = res.skipped
  } else {
    const all = def.engine === "safari" ? readSafariCookies(cookieFile) : readFirefoxCookies(cookieFile)
    for (const rec of all) {
      if (targets && !cookieDomainMatches(rec.hostKey, targets)) continue
      if (rec.expirationDate !== undefined && rec.expirationDate <= nowSeconds) {
        skipped++
        continue
      }
      records.push(rec)
    }
  }

  if (records.length === 0) return { imported: 0, skipped, domains: [], totalDomains: 0 }

  const importedDomains = new Set<string>()
  let imported = 0
  for (const record of records) {
    try {
      await opts.cookieStore.set(toCookieDetails(record))
      imported++
      importedDomains.add(record.hostKey.replace(/^\.+/, "").toLowerCase())
    } catch {
      skipped++
    }
  }
  if (imported > 0 && opts.cookieStore.flushStore) {
    try {
      await opts.cookieStore.flushStore()
    } catch {}
  }

  const sorted = [...importedDomains].sort()
  return {
    imported,
    skipped,
    domains: sorted.slice(0, MAX_SUMMARY_DOMAINS),
    totalDomains: sorted.length,
  }
}

export async function importBrowserCookiesSafe(opts: ImportBrowserCookiesOptions): Promise<ChromeCookieImportResult> {
  try {
    return { ok: true, ...(await importBrowserCookies(opts)) }
  } catch (err) {
    return toFailure(err)
  }
}

export async function importChromeCookies(opts: ImportChromeCookiesOptions): Promise<CookieImportSummary> {
  const platform = opts.platform ?? process.platform
  const userDataDir = chromeUserDataDir({ platform, homeDir: opts.homeDir, userDataDir: opts.userDataDir })
  const targets = normalizeTargetDomains(opts.domains)
  if (targets.length === 0) throw new BrowserCookieError("INVALID_DOMAIN", "Enter at least one valid domain")
  if (!existsSync(userDataDir)) throw new BrowserCookieError("CHROME_NOT_FOUND", `Chrome not found at ${userDataDir}`)
  const res = await importBrowserCookies({
    sourceId: "chrome",
    profileId: opts.profileId,
    domains: targets,
    cookieStore: opts.cookieStore,
    platform,
    homeDir: opts.homeDir,
    userDataDir,
    runCommand: opts.runCommand,
    useNativeAddon: false,
    nowMs: opts.nowMs,
  })
  return { imported: res.imported, skipped: res.skipped, domains: res.domains }
}

export async function importChromeCookiesSafe(opts: ImportChromeCookiesOptions): Promise<ChromeCookieImportResult> {
  try {
    return { ok: true, ...(await importChromeCookies(opts)) }
  } catch (err) {
    return toFailure(err)
  }
}

export async function summarizeSessionCookies(cookieStore: CookieStoreTarget): Promise<BrowserCookieSummary> {
  const cookies = cookieStore.get ? await cookieStore.get({}) : []
  const byDomain = new Map<string, number>()
  for (const cookie of cookies) {
    const domain = cookie.domain?.replace(/^\.+/, "").toLowerCase()
    if (!domain) continue
    byDomain.set(domain, (byDomain.get(domain) ?? 0) + 1)
  }
  const domains = [...byDomain.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_SUMMARY_DOMAINS)
    .map(([domain]) => domain)
  return { count: cookies.length, totalDomains: byDomain.size, domains }
}

export async function summarizeSessionCookiesSafe(cookieStore: CookieStoreTarget): Promise<BrowserCookieSummaryResult> {
  try {
    return { ok: true, ...(await summarizeSessionCookies(cookieStore)) }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  }
}

export async function clearSessionCookiesSafe(ses: CookieClearSession): Promise<BrowserCookieClearResult> {
  try {
    const before = ses.cookies.get ? (await ses.cookies.get({})).length : 0
    await ses.clearStorageData({ storages: ["cookies"] })
    if (ses.cookies.flushStore) await ses.cookies.flushStore()
    return { ok: true, cleared: before }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  }
}
