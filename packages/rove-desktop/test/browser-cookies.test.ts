import { afterEach, describe, expect, test } from "bun:test"
import { createCipheriv, createHash } from "node:crypto"
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  ChromeCookieError,
  type CommandRunner,
  type ElectronCookieDetails,
  chromeTimeToUnixSeconds,
  chromeUserDataDir,
  cookieDomainMatches,
  decryptChromeCookieValue,
  deriveChromeKey,
  discoverChromeProfiles,
  importChromeCookies,
  importChromeCookiesSafe,
  listChromeProfilesSafe,
  normalizeTargetDomains,
  parseLocalStateProfiles,
} from "../src/browser/cookies/browser-cookies"

interface SqliteExecDb {
  exec(sql: string): void
  prepare(sql: string): { run(...params: unknown[]): unknown }
  close(): void
}

interface SeedRow {
  host_key: string
  name: string
  value: string
  encrypted_value: Buffer | null
  path?: string
  expires_utc?: number
  is_secure?: number
  is_httponly?: number
  samesite?: number
}

function encryptV10(plaintext: string, key: Buffer, hostKeyForV24?: string): Buffer {
  const cipher = createCipheriv("aes-128-cbc", key, Buffer.alloc(16, 0x20))
  const body = hostKeyForV24
    ? Buffer.concat([createHash("sha256").update(hostKeyForV24).digest(), Buffer.from(plaintext, "utf8")])
    : Buffer.from(plaintext, "utf8")
  return Buffer.concat([Buffer.from("v10", "ascii"), cipher.update(body), cipher.final()])
}

const unixToWebkit = (seconds: number): number => (seconds + 11_644_473_600) * 1_000_000

function createCookieDb(dbPath: string, rows: readonly SeedRow[], wal = false): SqliteExecDb {
  const mod = process.getBuiltinModule?.("node:sqlite") as
    | { DatabaseSync: new (path: string) => SqliteExecDb }
    | undefined
  if (!mod?.DatabaseSync) throw new Error("node:sqlite is unavailable")
  const db = new mod.DatabaseSync(dbPath)
  if (wal) db.exec("PRAGMA journal_mode=WAL;")
  db.exec(
    "CREATE TABLE cookies (host_key TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, encrypted_value BLOB, path TEXT NOT NULL, expires_utc INTEGER NOT NULL, is_secure INTEGER NOT NULL, is_httponly INTEGER NOT NULL, samesite INTEGER NOT NULL);",
  )
  const stmt = db.prepare(
    "INSERT INTO cookies (host_key, name, value, encrypted_value, path, expires_utc, is_secure, is_httponly, samesite) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  for (const r of rows) {
    stmt.run(
      r.host_key,
      r.name,
      r.value,
      r.encrypted_value,
      r.path ?? "/",
      r.expires_utc ?? 0,
      r.is_secure ?? 1,
      r.is_httponly ?? 1,
      r.samesite ?? 1,
    )
  }
  return db
}

const cleanupPaths: string[] = []
const restoreModes: Array<{ path: string; mode: number }> = []
const openDbs: SqliteExecDb[] = []

afterEach(() => {
  while (openDbs.length) {
    try {
      openDbs.pop()?.close()
    } catch {}
  }
  while (restoreModes.length) {
    const item = restoreModes.pop()
    if (item) {
      try {
        chmodSync(item.path, item.mode)
      } catch {}
    }
  }
  while (cleanupPaths.length) {
    const dir = cleanupPaths.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-chrome-test-"))
  cleanupPaths.push(dir)
  return dir
}

describe("browser-cookies timestamps", () => {
  test("converts Chrome WebKit microsecond timestamps to Unix seconds and handles session cookies", () => {
    expect(chromeTimeToUnixSeconds(0)).toBeUndefined()
    expect(chromeTimeToUnixSeconds(0n)).toBeUndefined()
    expect(chromeTimeToUnixSeconds(-100)).toBeUndefined()
    expect(chromeTimeToUnixSeconds(null)).toBeUndefined()
    expect(chromeTimeToUnixSeconds(undefined)).toBeUndefined()
    const unix = 1_767_225_600
    expect(chromeTimeToUnixSeconds(unixToWebkit(unix))).toBe(unix)
    expect(chromeTimeToUnixSeconds(BigInt(unix + 11_644_473_600) * 1_000_000n)).toBe(unix)
    expect(chromeTimeToUnixSeconds(String(BigInt(unix + 11_644_473_600) * 1_000_000n))).toBe(unix)
    expect(chromeTimeToUnixSeconds(1_000_000)).toBe(0)
  })
})

describe("browser-cookies domain filtering", () => {
  test("normalizes URLs, ports, leading dots, and delimited domain lists", () => {
    expect(normalizeTargetDomains("https://App.GitHub.com/pulls?q=1")).toEqual(["app.github.com"])
    expect(normalizeTargetDomains(" .github.com, localhost:3000 ; 127.0.0.1:8080 ")).toEqual([
      "github.com",
      "localhost",
      "127.0.0.1",
    ])
    expect(normalizeTargetDomains("   ")).toEqual([])
    expect(normalizeTargetDomains("not..valid")).toEqual([])
  })

  test("matches exact host and parent domains while blocking unrelated, sibling, TLD, and IP suffix matches", () => {
    const targets = ["app.github.com"]
    expect(cookieDomainMatches("app.github.com", targets)).toBe(true)
    expect(cookieDomainMatches(".app.github.com", targets)).toBe(true)
    expect(cookieDomainMatches(".github.com", targets)).toBe(true)
    expect(cookieDomainMatches("github.com", targets)).toBe(true)
    expect(cookieDomainMatches(".gist.github.com", targets)).toBe(false)
    expect(cookieDomainMatches("evilgithub.com", targets)).toBe(false)
    expect(cookieDomainMatches(".com", targets)).toBe(false)
    expect(cookieDomainMatches(".google.com", targets)).toBe(false)
    expect(cookieDomainMatches(".co.uk", ["shop.example.co.uk"])).toBe(false)
    expect(cookieDomainMatches(".example.co.uk", ["shop.example.co.uk"])).toBe(true)
    expect(cookieDomainMatches("127.0.0.1", ["127.0.0.1"])).toBe(true)
    expect(cookieDomainMatches("0.0.1", ["127.0.0.1"])).toBe(false)
    expect(cookieDomainMatches("localhost", ["localhost"])).toBe(true)
  })
})

describe("browser-cookies AES-128-CBC v10 decryption", () => {
  test("decrypts macOS and Linux v10 values including Chromium v24+ SHA-256 host prefix", () => {
    const macKey = deriveChromeKey("super-secret-keychain-pass", "darwin")
    expect(decryptChromeCookieValue(encryptV10("gho_legacy_token_123", macKey), macKey, ".github.com")).toBe(
      "gho_legacy_token_123",
    )
    expect(
      decryptChromeCookieValue(encryptV10("gho_modern_✓_token", macKey, ".github.com"), macKey, ".github.com"),
    ).toBe("gho_modern_✓_token")
    expect(decryptChromeCookieValue(encryptV10("", macKey, ".github.com"), macKey, ".github.com")).toBe("")

    const linuxKey = deriveChromeKey("peanuts", "linux")
    expect(decryptChromeCookieValue(encryptV10("session=abc", linuxKey, "example.com"), linuxKey, "example.com")).toBe(
      "session=abc",
    )
  })

  test("returns null for wrong key, unsupported version prefix, or malformed ciphertext", () => {
    const key = deriveChromeKey("right-pass", "darwin")
    const enc = encryptV10("secret-value", key)
    expect(decryptChromeCookieValue(enc, deriveChromeKey("wrong-pass", "darwin"))).toBeNull()
    expect(decryptChromeCookieValue(Buffer.from("v20abcdefghijklmnop"), key)).toBeNull()
    expect(decryptChromeCookieValue(Buffer.from("v10short"), key)).toBeNull()
    expect(decryptChromeCookieValue(Buffer.from("v1"), key)).toBeNull()
  })
})

describe("browser-cookies profile discovery", () => {
  test("resolves platform default user data dirs and rejects unsupported platforms", () => {
    expect(chromeUserDataDir({ platform: "darwin", homeDir: "/Users/test" })).toBe(
      "/Users/test/Library/Application Support/Google/Chrome",
    )
    expect(chromeUserDataDir({ platform: "linux", homeDir: "/home/test" })).toBe("/home/test/.config/google-chrome")
    expect(() => chromeUserDataDir({ platform: "win32", homeDir: "C:\\Users\\test" })).toThrow(ChromeCookieError)
    const unsupported = listChromeProfilesSafe({ platform: "win32", homeDir: "C:\\Users\\test" })
    expect(unsupported.ok).toBe(false)
    if (!unsupported.ok) expect(unsupported.code).toBe("UNSUPPORTED_PLATFORM")
  })

  test("parses Local State display names and discovers Default and Profile * directories", () => {
    const parsed = parseLocalStateProfiles(
      JSON.stringify({
        profile: {
          last_used: "Profile 2",
          info_cache: {
            Default: { name: "Personal" },
            "Profile 1": { shortcut_name: "Client" },
            "Profile 2": { gaia_name: "Work Account" },
          },
        },
      }),
    )
    expect(parsed).toEqual({
      lastUsed: "Profile 2",
      names: { Default: "Personal", "Profile 1": "Client", "Profile 2": "Work Account" },
    })
    expect(parseLocalStateProfiles("{bad json")).toEqual({ names: {} })

    const root = makeTempDir()
    writeFileSync(
      join(root, "Local State"),
      JSON.stringify({
        profile: {
          last_used: "Profile 2",
          info_cache: { Default: { name: "Personal" }, "Profile 2": { name: "Work" } },
        },
      }),
    )
    for (const dir of ["Default", "Profile 1", "Profile 2", "Profile 3", "System Profile", "Guest Profile"]) {
      mkdirSync(join(root, dir), { recursive: true })
    }
    writeFileSync(join(root, "Default", "Cookies"), "")
    writeFileSync(join(root, "Profile 1", "Cookies"), "")
    mkdirSync(join(root, "Profile 2", "Network"), { recursive: true })
    writeFileSync(join(root, "Profile 2", "Network", "Cookies"), "")
    writeFileSync(join(root, "System Profile", "Cookies"), "")

    expect(discoverChromeProfiles({ platform: "darwin", userDataDir: root })).toEqual([
      { id: "Profile 2", name: "Work" },
      { id: "Default", name: "Personal" },
      { id: "Profile 1", name: "Profile 1" },
    ])
  })
})

describe("browser-cookies end-to-end import and degradation", () => {
  test("copies WAL SQLite snapshot, decrypts matching domain cookies, sets them, and cleans up temp copies", async () => {
    const root = makeTempDir()
    const profileDir = join(root, "Default")
    mkdirSync(profileDir, { recursive: true })

    const secret = "mac-keychain-chrome-pass"
    const key = deriveChromeKey(secret, "darwin")
    const nowSec = 1_767_225_600
    const future = unixToWebkit(nowSec + 3600)
    const expired = unixToWebkit(nowSec - 60)

    const db = createCookieDb(
      join(profileDir, "Cookies"),
      [
        {
          host_key: ".github.com",
          name: "user_session",
          value: "",
          encrypted_value: encryptV10("sess_v24_secret", key, ".github.com"),
          expires_utc: future,
          samesite: 1,
        },
        {
          host_key: "app.github.com",
          name: "__Host-csrf",
          value: "",
          encrypted_value: encryptV10("csrf_legacy", key),
          expires_utc: 0,
          samesite: 2,
        },
        {
          host_key: "app.github.com",
          name: "theme",
          value: "dark",
          encrypted_value: null,
          path: "/org",
          is_secure: 0,
          is_httponly: 0,
          samesite: -1,
        },
        { host_key: ".github.com", name: "old", value: "stale", encrypted_value: null, expires_utc: expired },
        {
          host_key: ".github.com",
          name: "corrupt",
          value: "",
          encrypted_value: Buffer.from("v10notvalidblock"),
          expires_utc: future,
        },
        {
          host_key: ".google.com",
          name: "SID",
          value: "",
          encrypted_value: encryptV10("must_not_import", key, ".google.com"),
          expires_utc: future,
        },
      ],
      true,
    )
    openDbs.push(db)

    const commands: Array<{ cmd: string; args: readonly string[] }> = []
    const runCommand: CommandRunner = async (cmd, args) => {
      commands.push({ cmd, args })
      return { stdout: `${secret}\n`, stderr: "", code: 0 }
    }
    const written: ElectronCookieDetails[] = []
    const beforeTmp = new Set(readdirSync(tmpdir()).filter((n) => n.startsWith("rove-chrome-cookies-")))

    const summary = await importChromeCookies({
      profileId: "Default",
      domains: "https://app.github.com/settings",
      cookieStore: {
        async set(details) {
          written.push(details)
        },
      },
      platform: "darwin",
      userDataDir: root,
      runCommand,
      nowMs: nowSec * 1000,
    })

    expect(readdirSync(tmpdir()).filter((n) => n.startsWith("rove-chrome-cookies-") && !beforeTmp.has(n))).toEqual([])
    expect(commands).toEqual([
      { cmd: "security", args: ["find-generic-password", "-w", "-s", "Chrome Safe Storage", "-a", "Chrome"] },
    ])
    expect(summary).toEqual({ imported: 3, skipped: 2, domains: ["app.github.com", "github.com"] })
    expect(written).toEqual([
      {
        url: "https://github.com/",
        name: "user_session",
        value: "sess_v24_secret",
        domain: ".github.com",
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "lax",
        expirationDate: nowSec + 3600,
      },
      {
        url: "https://app.github.com/",
        name: "__Host-csrf",
        value: "csrf_legacy",
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "strict",
      },
      {
        url: "http://app.github.com/org",
        name: "theme",
        value: "dark",
        path: "/org",
        secure: false,
        httpOnly: false,
        sameSite: "unspecified",
      },
    ])
  })

  test("skips Keychain prompt when no cookies match the requested domain", async () => {
    const root = makeTempDir()
    mkdirSync(join(root, "Default"), { recursive: true })
    const key = deriveChromeKey("unused", "darwin")
    createCookieDb(join(root, "Default", "Cookies"), [
      { host_key: ".example.com", name: "a", value: "", encrypted_value: encryptV10("1", key) },
    ]).close()

    let keychainCalls = 0
    const res = await importChromeCookiesSafe({
      profileId: "Default",
      domains: "github.com",
      cookieStore: { async set() {} },
      platform: "darwin",
      userDataDir: root,
      runCommand: async () => {
        keychainCalls++
        return { stdout: "", stderr: "", code: 0 }
      },
    })
    expect(res).toEqual({ ok: true, imported: 0, skipped: 0, domains: [] })
    expect(keychainCalls).toBe(0)
  })

  test("degrades cleanly on Keychain cancel, missing Chrome, invalid domain, traversal, and permission denied", async () => {
    const missing = listChromeProfilesSafe({
      platform: "darwin",
      userDataDir: join(tmpdir(), "nonexistent-chrome-dir"),
    })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.code).toBe("CHROME_NOT_FOUND")

    const root = makeTempDir()
    mkdirSync(join(root, "Default"), { recursive: true })
    const key = deriveChromeKey("pass", "darwin")
    createCookieDb(join(root, "Default", "Cookies"), [
      { host_key: ".github.com", name: "sid", value: "", encrypted_value: encryptV10("val", key) },
    ]).close()

    const base = { cookieStore: { async set() {} }, platform: "darwin" as const, userDataDir: root }
    const badDomain = await importChromeCookiesSafe({ ...base, profileId: "Default", domains: "   " })
    expect(!badDomain.ok && badDomain.code).toBe("INVALID_DOMAIN")

    const traversal = await importChromeCookiesSafe({ ...base, profileId: "../Default", domains: "github.com" })
    expect(!traversal.ok && traversal.code).toBe("PROFILE_NOT_FOUND")

    const denied = await importChromeCookiesSafe({
      ...base,
      profileId: "Default",
      domains: "github.com",
      runCommand: async () => ({ stdout: "", stderr: "User canceled the secret", code: 128 }),
    })
    expect(!denied.ok && denied.code).toBe("KEYCHAIN_DENIED")

    const notFoundKey = await importChromeCookiesSafe({
      ...base,
      profileId: "Default",
      domains: "github.com",
      runCommand: async () => ({ stdout: "", stderr: "could not be found in the keychain", code: 44 }),
    })
    expect(!notFoundKey.ok && notFoundKey.code).toBe("KEYCHAIN_NOT_FOUND")

    if (typeof process.getuid === "function" && process.getuid() !== 0) {
      const cookiesFile = join(root, "Default", "Cookies")
      chmodSync(cookiesFile, 0o000)
      restoreModes.push({ path: cookiesFile, mode: 0o600 })
      const permDenied = await importChromeCookiesSafe({ ...base, profileId: "Default", domains: "github.com" })
      expect(!permDenied.ok && permDenied.code).toBe("PERMISSION_DENIED")
    }
  })
})
