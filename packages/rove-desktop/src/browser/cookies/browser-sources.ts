import { type Dirent, existsSync, readFileSync, readdirSync, readlinkSync, statSync } from "node:fs"
import { hostname } from "node:os"
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path"
import { BrowserCookieError, isPermError, withSqliteSnapshot } from "./browser-cookie-types"
import { isSafariCookieJarDenied } from "./browser-cookies-safari"
import type { BrowserImportSourceInfo, BrowserImportSourceStatus, BrowserProfileInfo } from "../browser-protocol"
import {
  BROWSER_SOURCES,
  type BrowserPathContext,
  type BrowserSourceDefinition,
  makeBrowserPathContext,
  resolveSourceRoots,
} from "./browser-source-defs"

export {
  BROWSER_SOURCES,
  getBrowserSourceDefinition,
  makeBrowserPathContext,
  resolveSourceRoots,
} from "./browser-source-defs"

const PROFILE_DIR_RE = /^(?:Default|Profile [^\0/\\]+)$/
const SAFARI_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseLocalStateProfiles(raw: string): {
  readonly names: Readonly<Record<string, string>>
  readonly lastUsed?: string
  readonly appBound?: boolean
} {
  try {
    const parsed = JSON.parse(raw) as {
      profile?: { last_used?: unknown; info_cache?: Record<string, Record<string, unknown>> }
      os_crypt?: { app_bound_encrypted_key?: unknown }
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
    const appBound =
      typeof parsed.os_crypt?.app_bound_encrypted_key === "string" && parsed.os_crypt.app_bound_encrypted_key.length > 0
    return { names, ...(lastUsed ? { lastUsed } : {}), ...(appBound ? { appBound: true } : {}) }
  } catch {
    return { names: {} }
  }
}

export function parseFirefoxProfilesIni(ini: string, rootDir: string): BrowserProfileInfo[] {
  const out: BrowserProfileInfo[] = []
  let cur: { name?: string; path?: string; isRelative?: string } | null = null

  const flush = () => {
    if (cur?.path && !cur.path.includes("\0")) {
      const isRel = cur.isRelative === undefined || cur.isRelative === "1"
      let id: string | null = null
      if (isRel && !isAbsolute(cur.path)) {
        const resolved = resolve(rootDir, cur.path)
        const rel = relative(rootDir, resolved)
        if (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)) id = normalize(cur.path)
      } else if (!isRel && isAbsolute(cur.path)) {
        id = normalize(cur.path)
      }
      if (id) out.push({ id, name: cur.name?.trim() || id })
    }
    cur = null
  }

  for (const raw of ini.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith("[")) {
      flush()
      cur = /^\[Profile\d+\]$/i.test(line) ? {} : null
      continue
    }
    if (!cur) continue
    const idx = line.indexOf("=")
    if (idx === -1) continue
    const k = line.slice(0, idx).trim().toLowerCase()
    const v = line.slice(idx + 1).trim()
    if (k === "name") cur.name = v
    else if (k === "path") cur.path = v
    else if (k === "isrelative") cur.isRelative = v
  }
  flush()
  return out
}

function isRegularFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

export function findChromiumCookiesFile(profileDir: string): string | null {
  for (const rel of [join("Network", "Cookies"), "Cookies"]) {
    const candidate = join(profileDir, rel)
    if (isRegularFile(candidate)) return candidate
  }
  return null
}

function profileSortRank(id: string, lastUsed?: string): number {
  if (lastUsed && id === lastUsed) return -2
  if (id === "Default") return -1
  const match = /^Profile (\d+)$/.exec(id)
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER
}

function countSqliteCookies(dbPath: string, engine: "chromium" | "firefox"): number | undefined {
  try {
    return withSqliteSnapshot(dbPath, (db) => {
      if (engine === "chromium") {
        const tables = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'cookies'").all()
        if (tables.length === 0) return 0
        const rows = db.prepare("SELECT COUNT(*) AS count FROM cookies").all() as Array<{ count?: number }>
        return typeof rows[0]?.count === "number" ? rows[0].count : undefined
      }
      const rows = db.prepare("SELECT COUNT(*) AS count FROM moz_cookies WHERE originAttributes = ''").all() as Array<{
        count?: number
      }>
      return typeof rows[0]?.count === "number" ? rows[0].count : undefined
    })
  } catch {
    return undefined
  }
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as { code?: unknown } | null)?.code !== "ESRCH"
  }
}

export function isChromiumRunning(userDataDir: string, platform: NodeJS.Platform): boolean {
  if (platform === "win32") return false
  try {
    const target = readlinkSync(join(userDataDir, "SingletonLock"))
    const sepIdx = target.lastIndexOf("-")
    if (sepIdx <= 0) return false
    const host = target.slice(0, sepIdx)
    const pid = Number(target.slice(sepIdx + 1))
    if (host !== hostname() || !Number.isSafeInteger(pid) || pid <= 0) return false
    return isPidAlive(pid)
  } catch {
    return false
  }
}

function isSafeChromiumProfileDir(id: string): boolean {
  return id.length > 0 && id !== "." && id !== ".." && !/[\\/]/.test(id) && !id.includes("\0")
}

export function discoverChromiumProfiles(
  userDataDir: string,
  opts?: { readonly includeCounts?: boolean },
): { readonly profiles: BrowserProfileInfo[]; readonly appBound: boolean } {
  if (!existsSync(userDataDir)) {
    throw new BrowserCookieError("CHROME_NOT_FOUND", `Browser directory not found at ${userDataDir}`)
  }
  let entries: Dirent[]
  try {
    entries = readdirSync(userDataDir, { withFileTypes: true })
  } catch (err) {
    throw new BrowserCookieError(
      isPermError(err) ? "PERMISSION_DENIED" : "CHROME_NOT_FOUND",
      err instanceof Error ? err.message : String(err),
    )
  }

  let localState: ReturnType<typeof parseLocalStateProfiles> = { names: {} }
  const localStatePath = join(userDataDir, "Local State")
  if (existsSync(localStatePath)) {
    try {
      localState = parseLocalStateProfiles(readFileSync(localStatePath, "utf8"))
    } catch (err) {
      if (isPermError(err)) throw new BrowserCookieError("PERMISSION_DENIED", "Permission denied reading Local State")
    }
  }

  const seen = new Set<string>()
  const found: BrowserProfileInfo[] = []
  const addCandidate = (id: string) => {
    if (seen.has(id) || !isSafeChromiumProfileDir(id)) return
    const db = findChromiumCookiesFile(join(userDataDir, id))
    if (!db) return
    seen.add(id)
    const cookieCount = opts?.includeCounts ? countSqliteCookies(db, "chromium") : undefined
    found.push({ id, name: localState.names[id] ?? id, ...(cookieCount !== undefined ? { cookieCount } : {}) })
  }

  for (const id of Object.keys(localState.names)) addCandidate(id)
  for (const entry of entries) {
    const id = String(entry.name)
    if (entry.isDirectory() && PROFILE_DIR_RE.test(id)) addCandidate(id)
  }

  found.sort((a, b) => {
    const diff = profileSortRank(a.id, localState.lastUsed) - profileSortRank(b.id, localState.lastUsed)
    return diff !== 0 ? diff : a.id.localeCompare(b.id)
  })
  return { profiles: found, appBound: localState.appBound === true }
}

function discoverFirefoxProfilesInRoot(
  rootDir: string,
  platform: NodeJS.Platform,
  includeCounts: boolean,
): BrowserProfileInfo[] {
  if (!existsSync(rootDir)) return []
  const iniPath = join(rootDir, "profiles.ini")
  const declared = existsSync(iniPath) ? parseFirefoxProfilesIni(readFileSync(iniPath, "utf8"), rootDir) : []
  const out: BrowserProfileInfo[] = []
  const seen = new Set<string>()

  const addIfCookieDb = (id: string, name: string) => {
    const dir = isAbsolute(id) ? id : join(rootDir, id)
    const db = join(dir, "cookies.sqlite")
    if (!isRegularFile(db) || seen.has(dir)) return
    seen.add(dir)
    const cookieCount = includeCounts ? countSqliteCookies(db, "firefox") : undefined
    out.push({ id, name, ...(cookieCount !== undefined ? { cookieCount } : {}) })
  }

  for (const p of declared) addIfCookieDb(p.id, p.name)
  if (out.length > 0) return out

  const scanRoot = platform === "linux" ? rootDir : join(rootDir, "Profiles")
  if (!existsSync(scanRoot)) return []
  try {
    for (const entry of readdirSync(scanRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const id = platform === "linux" ? entry.name : join("Profiles", entry.name)
      addIfCookieDb(id, entry.name)
    }
  } catch {}
  return out
}

function discoverSafariProfiles(cookiesRoot: string): BrowserProfileInfo[] {
  const defaultJar = join(cookiesRoot, "Cookies.binarycookies")
  const profiles: BrowserProfileInfo[] = []
  if (isRegularFile(defaultJar)) profiles.push({ id: ".", name: "Safari" })
  const storesDir = join(dirname(cookiesRoot), "WebKit", "WebsiteDataStore")
  if (existsSync(storesDir)) {
    try {
      for (const entry of readdirSync(storesDir)
        .filter((n) => SAFARI_UUID_RE.test(n))
        .sort()) {
        const dir = join(storesDir, entry, "Cookies")
        if (isRegularFile(join(dir, "Cookies.binarycookies"))) profiles.push({ id: dir, name: entry })
      }
    } catch {}
  }
  return profiles
}

export function resolveCookieFileForSource(
  def: BrowserSourceDefinition,
  ctx: BrowserPathContext,
  profileId: string,
  userDataDirOverride?: string,
): { readonly cookieFile: string; readonly rootDir: string } {
  const roots = userDataDirOverride ? [userDataDirOverride] : resolveSourceRoots(def, ctx)
  if (roots.length === 0) {
    throw new BrowserCookieError("UNSUPPORTED_PLATFORM", `${def.name} is not supported on ${ctx.platform}`)
  }

  if (def.engine === "safari") {
    const root = roots[0]!
    const targetDir = profileId === "." ? root : profileId
    const resolvedRoot = resolve(dirname(root))
    const resolvedTarget = resolve(targetDir)
    if (!resolvedTarget.startsWith(`${resolvedRoot}${sep}`) && resolvedTarget !== resolve(root)) {
      throw new BrowserCookieError("PROFILE_NOT_FOUND", `Invalid Safari profile "${profileId}"`)
    }
    const jar = join(resolvedTarget, "Cookies.binarycookies")
    if (!isRegularFile(jar)) throw new BrowserCookieError("PROFILE_NOT_FOUND", "Safari cookie store not found")
    return { cookieFile: jar, rootDir: root }
  }

  if (def.engine === "firefox") {
    if (!profileId.includes("\0")) {
      for (const root of roots) {
        const resolvedRoot = resolve(root)
        const candidateDir = isAbsolute(profileId) ? resolve(profileId) : resolve(resolvedRoot, profileId)
        const rel = relative(resolvedRoot, candidateDir)
        const withinRoot = rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
        let allowed = withinRoot
        if (!allowed && isAbsolute(profileId)) {
          const iniPath = join(resolvedRoot, "profiles.ini")
          if (existsSync(iniPath)) {
            try {
              const declared = parseFirefoxProfilesIni(readFileSync(iniPath, "utf8"), resolvedRoot)
              allowed = declared.some((p) => isAbsolute(p.id) && resolve(p.id) === candidateDir)
            } catch {}
          }
        }
        if (!allowed) continue
        const db = join(candidateDir, "cookies.sqlite")
        if (isRegularFile(db)) return { cookieFile: db, rootDir: root }
      }
    }
    throw new BrowserCookieError("PROFILE_NOT_FOUND", `No Firefox cookie store found for "${profileId}"`)
  }

  const root = roots[0]!
  const base = resolve(root)
  const profileDir = resolve(base, profileId)
  if (!isSafeChromiumProfileDir(profileId) || profileId.includes("..") || !profileDir.startsWith(`${base}${sep}`)) {
    throw new BrowserCookieError("PROFILE_NOT_FOUND", `Invalid profile "${profileId}"`)
  }
  const db = findChromiumCookiesFile(profileDir)
  if (!db) throw new BrowserCookieError("PROFILE_NOT_FOUND", `No Cookies store found for "${profileId}"`)
  return { cookieFile: db, rootDir: root }
}

export function discoverBrowserSources(opts?: {
  readonly platform?: NodeJS.Platform
  readonly homeDir?: string
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly includeCounts?: boolean
}): BrowserImportSourceInfo[] {
  const ctx = makeBrowserPathContext(opts)
  const includeCounts = opts?.includeCounts ?? false
  const results: BrowserImportSourceInfo[] = []

  for (const def of BROWSER_SOURCES) {
    if (!def.platforms.includes(ctx.platform)) continue
    const roots = resolveSourceRoots(def, ctx)
    if (roots.length === 0) continue

    if (def.engine === "safari") {
      const root = roots[0]!
      const profiles = discoverSafariProfiles(root)
      if (profiles.length === 0) continue
      const denied = isSafariCookieJarDenied(join(root, "Cookies.binarycookies"))
      results.push({
        id: def.id,
        name: def.name,
        engine: def.engine,
        profiles,
        status: denied ? "needs_full_disk_access" : "ready",
        running: false,
      })
      continue
    }

    if (def.engine === "firefox") {
      const all: BrowserProfileInfo[] = []
      const seen = new Set<string>()
      for (const root of roots) {
        const primary = root === roots[0]
        for (const p of discoverFirefoxProfilesInRoot(root, ctx.platform, includeCounts)) {
          const abs = isAbsolute(p.id) ? p.id : resolve(root, p.id)
          if (seen.has(abs)) continue
          seen.add(abs)
          all.push(primary ? p : { ...p, id: abs })
        }
      }
      if (all.length === 0) continue
      results.push({ id: def.id, name: def.name, engine: def.engine, profiles: all, status: "ready", running: false })
      continue
    }

    const root = roots[0]!
    if (!existsSync(root)) continue
    try {
      const { profiles, appBound } = discoverChromiumProfiles(root, { includeCounts })
      if (profiles.length === 0) continue
      const status: BrowserImportSourceStatus = ctx.platform === "win32" && appBound ? "app_bound_unsupported" : "ready"
      results.push({
        id: def.id,
        name: def.name,
        engine: def.engine,
        profiles,
        status,
        running: isChromiumRunning(root, ctx.platform),
      })
    } catch {}
  }

  return results
}
