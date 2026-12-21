import { afterEach, describe, expect, test } from "bun:test"
import { createCipheriv, createHash } from "node:crypto"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  type CommandRunner,
  type ElectronCookieDetails,
  clearSessionCookiesSafe,
  decryptChromeCookieValue,
  deriveChromeKey,
  importBrowserCookies,
  importBrowserCookiesSafe,
  listBrowserSourcesSafe,
  summarizeSessionCookiesSafe,
} from "../src/browser/cookies/browser-cookies"
import { readFirefoxCookies } from "../src/browser/cookies/browser-cookies-firefox"
import { parseSafariBinaryCookies } from "../src/browser/cookies/browser-cookies-safari"
import { decodeWindowsWrappedKey } from "../src/browser/cookies/browser-keychain"
import { parseFirefoxProfilesIni } from "../src/browser/cookies/browser-sources"

interface SqliteExecDb {
  exec(sql: string): void
  prepare(sql: string): { run(...params: unknown[]): unknown }
  close(): void
}

function openSqlite(dbPath: string): SqliteExecDb {
  const mod = process.getBuiltinModule?.("node:sqlite") as
    | { DatabaseSync: new (path: string) => SqliteExecDb }
    | undefined
  if (!mod?.DatabaseSync) throw new Error("node:sqlite is unavailable")
  return new mod.DatabaseSync(dbPath)
}

function buildSafariBinaryCookies(
  pages: readonly (readonly {
    domain: string
    name: string
    path: string
    value: string
    flags?: number
    expiryAppleSec?: number
  }[])[],
): Buffer {
  const pageBufs = pages.map((cookies) => {
    const records = cookies.map((c) => {
      const domainBuf = Buffer.from(`${c.domain}\0`, "utf8")
      const nameBuf = Buffer.from(`${c.name}\0`, "utf8")
      const pathBuf = Buffer.from(`${c.path}\0`, "utf8")
      const valueBuf = Buffer.from(`${c.value}\0`, "utf8")
      const headerSize = 56
      const urlOff = headerSize
      const nameOff = urlOff + domainBuf.length
      const pathOff = nameOff + nameBuf.length
      const valOff = pathOff + pathBuf.length
      const total = valOff + valueBuf.length
      const rec = Buffer.alloc(total)
      rec.writeUInt32LE(total, 0)
      rec.writeUInt32LE(c.flags ?? 0, 8)
      rec.writeUInt32LE(urlOff, 16)
      rec.writeUInt32LE(nameOff, 20)
      rec.writeUInt32LE(pathOff, 24)
      rec.writeUInt32LE(valOff, 28)
      rec.writeDoubleLE(c.expiryAppleSec ?? 0, 40)
      domainBuf.copy(rec, urlOff)
      nameBuf.copy(rec, nameOff)
      pathBuf.copy(rec, pathOff)
      valueBuf.copy(rec, valOff)
      return rec
    })
    const tableEnd = 12 + records.length * 4
    const pageSize = tableEnd + records.reduce((sum, r) => sum + r.length, 0)
    const page = Buffer.alloc(pageSize)
    page.writeUInt32LE(0x00000100, 0)
    page.writeUInt32LE(records.length, 4)
    let cursor = tableEnd
    records.forEach((rec, idx) => {
      page.writeUInt32LE(cursor, 8 + idx * 4)
      rec.copy(page, cursor)
      cursor += rec.length
    })
    return page
  })

  const header = Buffer.alloc(8 + pageBufs.length * 4)
  header.write("cook", 0, "latin1")
  header.writeUInt32BE(pageBufs.length, 4)
  pageBufs.forEach((p, idx) => header.writeUInt32BE(p.length, 8 + idx * 4))
  return Buffer.concat([header, ...pageBufs, Buffer.alloc(8)])
}

function encryptV10(plaintext: string, key: Buffer, hostKeyForV24?: string): Buffer {
  const cipher = createCipheriv("aes-128-cbc", key, Buffer.alloc(16, 0x20))
  const body = hostKeyForV24
    ? Buffer.concat([createHash("sha256").update(hostKeyForV24).digest(), Buffer.from(plaintext, "utf8")])
    : Buffer.from(plaintext, "utf8")
  return Buffer.concat([Buffer.from("v10", "ascii"), cipher.update(body), cipher.final()])
}

function encryptWinGcm(plaintext: string, key: Buffer, hostKeyForV24?: string): Buffer {
  const nonce = Buffer.from("0123456789ab", "ascii")
  const cipher = createCipheriv("aes-256-gcm", key, nonce)
  const body = hostKeyForV24
    ? Buffer.concat([createHash("sha256").update(hostKeyForV24).digest(), Buffer.from(plaintext, "utf8")])
    : Buffer.from(plaintext, "utf8")
  const ciphertext = Buffer.concat([cipher.update(body), cipher.final()])
  return Buffer.concat([Buffer.from("v10", "ascii"), nonce, ciphertext, cipher.getAuthTag()])
}

const cleanupDirs: string[] = []
const restorePerms: Array<{ path: string; mode: number }> = []

afterEach(() => {
  while (restorePerms.length) {
    const item = restorePerms.pop()
    if (item) {
      try {
        chmodSync(item.path, item.mode)
      } catch {}
    }
  }
  while (cleanupDirs.length) {
    const dir = cleanupDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-multi-browser-test-"))
  cleanupDirs.push(dir)
  return dir
}

describe("Safari binarycookies parsing and import", () => {
  test("parses multi-page binarycookies, converts Apple epoch, and rejects corrupt files", () => {
    const appleExpiry = 800_000_000
    const buf = buildSafariBinaryCookies([
      [
        {
          domain: ".github.com",
          name: "user_session",
          path: "/",
          value: "gh_safari_token",
          flags: 0x5,
          expiryAppleSec: appleExpiry,
        },
        {
          domain: "localhost",
          name: "dev_sid",
          path: "/admin",
          value: "local123",
          flags: 0x0,
          expiryAppleSec: 0,
        },
      ],
    ])

    const parsed = parseSafariBinaryCookies(buf)
    expect(parsed).toEqual([
      {
        hostKey: ".github.com",
        name: "user_session",
        value: "gh_safari_token",
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "lax",
        expirationDate: appleExpiry + 978_307_200,
      },
      {
        hostKey: "localhost",
        name: "dev_sid",
        value: "local123",
        path: "/admin",
        secure: false,
        httpOnly: false,
        sameSite: "lax",
      },
    ])

    expect(() => parseSafariBinaryCookies(Buffer.from("nope"))).toThrow()
    expect(() => parseSafariBinaryCookies(buf.subarray(0, buf.length - 3))).toThrow()
  })

  test("imports Safari profile end-to-end into Electron cookie store with full import", async () => {
    const home = makeTempDir()
    const cookiesDir = join(home, "Library", "Containers", "com.apple.Safari", "Data", "Library", "Cookies")
    mkdirSync(cookiesDir, { recursive: true })
    const futureApple = Math.floor(Date.now() / 1000) - 978_307_200 + 3600
    writeFileSync(
      join(cookiesDir, "Cookies.binarycookies"),
      buildSafariBinaryCookies([
        [
          {
            domain: ".vercel.com",
            name: "authorization",
            path: "/",
            value: "v_tok",
            flags: 0x5,
            expiryAppleSec: futureApple,
          },
        ],
      ]),
    )

    const discovered = listBrowserSourcesSafe({ platform: "darwin", homeDir: home })
    expect(discovered.ok).toBe(true)
    if (discovered.ok) {
      expect(discovered.sources.map((s) => s.id)).toEqual(["safari"])
      expect(discovered.sources[0]?.status).toBe("ready")
    }

    const written: ElectronCookieDetails[] = []
    let flushed = false
    const summary = await importBrowserCookies({
      sourceId: "safari",
      profileId: ".",
      platform: "darwin",
      homeDir: home,
      cookieStore: {
        async set(details) {
          written.push(details)
        },
        async flushStore() {
          flushed = true
        },
      },
    })
    expect(summary).toEqual({ imported: 1, skipped: 0, domains: ["vercel.com"], totalDomains: 1 })
    expect(flushed).toBe(true)
    expect(written[0]?.name).toBe("authorization")
    expect(written[0]?.value).toBe("v_tok")
  })
})

describe("Firefox and Zen cookie import", () => {
  test("parses profiles.ini safely and skips traversal paths", () => {
    const ini = [
      "[Install123]",
      "Default=Profiles/default-release",
      "[Profile0]",
      "Name=Work",
      "IsRelative=1",
      "Path=Profiles/work.default",
      "[Profile1]",
      "Name=Evil",
      "IsRelative=1",
      "Path=../../etc",
    ].join("\n")
    expect(parseFirefoxProfilesIni(ini, "/tmp/firefox")).toEqual([{ id: "Profiles/work.default", name: "Work" }])
  })

  test("reads Firefox schema 16 millisecond expiry and ignores non-default containers", async () => {
    const home = makeTempDir()
    const ffRoot = join(home, "Library", "Application Support", "Firefox")
    const profileDir = join(ffRoot, "Profiles", "work.default")
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(join(ffRoot, "profiles.ini"), "[Profile0]\nName=Work\nIsRelative=1\nPath=Profiles/work.default\n")

    const nowSec = 1_767_225_600
    const db = openSqlite(join(profileDir, "cookies.sqlite"))
    db.exec("PRAGMA user_version = 16;")
    db.exec(
      "CREATE TABLE moz_cookies (host TEXT, name TEXT, value TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER, originAttributes TEXT);",
    )
    const stmt = db.prepare(
      "INSERT INTO moz_cookies (host, name, value, path, expiry, isSecure, isHttpOnly, sameSite, originAttributes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    stmt.run(".github.com", "logged_in", "yes", "/", (nowSec + 7200) * 1000, 1, 1, 1, "")
    stmt.run(".github.com", "container_only", "skip", "/", (nowSec + 7200) * 1000, 1, 1, 1, "^userContextId=2")
    db.close()

    const records = readFirefoxCookies(join(profileDir, "cookies.sqlite"))
    expect(records).toEqual([
      {
        hostKey: ".github.com",
        name: "logged_in",
        value: "yes",
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "lax",
        expirationDate: nowSec + 7200,
      },
    ])

    const discovered = listBrowserSourcesSafe({ platform: "darwin", homeDir: home, includeCounts: true })
    expect(discovered.ok).toBe(true)
    if (discovered.ok) {
      expect(discovered.sources[0]?.id).toBe("firefox")
      expect(discovered.sources[0]?.profiles[0]?.cookieCount).toBe(1)
    }

    const written: ElectronCookieDetails[] = []
    const res = await importBrowserCookiesSafe({
      sourceId: "firefox",
      profileId: "Profiles/work.default",
      platform: "darwin",
      homeDir: home,
      nowMs: nowSec * 1000,
      cookieStore: {
        async set(d) {
          written.push(d)
        },
      },
    })
    expect(res).toEqual({ ok: true, imported: 1, skipped: 0, domains: ["github.com"], totalDomains: 1 })
    expect(written[0]?.value).toBe("yes")

    const outsideDir = makeTempDir()
    const outsideDb = openSqlite(join(outsideDir, "cookies.sqlite"))
    outsideDb.exec(
      "CREATE TABLE moz_cookies (host TEXT, name TEXT, value TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER, originAttributes TEXT);",
    )
    outsideDb.close()
    const rejected = await importBrowserCookiesSafe({
      sourceId: "firefox",
      profileId: outsideDir,
      platform: "darwin",
      homeDir: home,
      cookieStore: { async set() {} },
    })
    expect(rejected.ok).toBe(false)
    if (!rejected.ok) expect(rejected.code).toBe("PROFILE_NOT_FOUND")
  })
})

describe("Multi-browser Chromium discovery, partitioned cookies, and Windows handling", () => {
  test("discovers Arc and Brave with browser-specific Keychain items and skips partitioned cookies", async () => {
    const home = makeTempDir()
    const arcRoot = join(home, "Library", "Application Support", "Arc", "User Data")
    const arcProfile = join(arcRoot, "Default", "Network")
    mkdirSync(arcProfile, { recursive: true })
    writeFileSync(
      join(arcRoot, "Local State"),
      JSON.stringify({ profile: { info_cache: { Default: { name: "Space 1" } } } }),
    )

    const key = deriveChromeKey("arc-secret", "darwin")
    const nowSec = 1_767_225_600
    const futureWebkit = (nowSec + 3600 + 11_644_473_600) * 1_000_000
    const db = openSqlite(join(arcProfile, "Cookies"))
    db.exec("CREATE TABLE meta (key TEXT UNIQUE, value TEXT); INSERT INTO meta VALUES ('version', '24');")
    db.exec(
      "CREATE TABLE cookies (host_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, path TEXT, expires_utc INTEGER, is_secure INTEGER, is_httponly INTEGER, samesite INTEGER, top_frame_site_key TEXT);",
    )
    const stmt = db.prepare("INSERT INTO cookies VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    stmt.run(".linear.app", "session", "", encryptV10("lin_ok", key, ".linear.app"), "/", futureWebkit, 1, 1, 1, "")
    stmt.run(
      ".linear.app",
      "partitioned",
      "",
      encryptV10("skip_me", key, ".linear.app"),
      "/",
      futureWebkit,
      1,
      1,
      0,
      "https://embed.example",
    )
    db.close()

    const discovered = listBrowserSourcesSafe({ platform: "darwin", homeDir: home })
    expect(discovered.ok).toBe(true)
    if (discovered.ok) {
      expect(discovered.sources.map((s) => s.id)).toEqual(["arc"])
      expect(discovered.sources[0]?.profiles[0]?.name).toBe("Space 1")
    }

    const calls: Array<readonly string[]> = []
    const runCommand: CommandRunner = async (_cmd, args) => {
      calls.push(args)
      return { stdout: "arc-secret\n", stderr: "", code: 0 }
    }
    const written: ElectronCookieDetails[] = []
    const res = await importBrowserCookies({
      sourceId: "arc",
      profileId: "Default",
      platform: "darwin",
      homeDir: home,
      runCommand,
      nowMs: nowSec * 1000,
      cookieStore: {
        async set(d) {
          written.push(d)
        },
      },
    })
    expect(calls[0]).toEqual(["find-generic-password", "-w", "-s", "Arc Safe Storage", "-a", "Arc"])
    expect(res).toEqual({ imported: 1, skipped: 1, domains: ["linear.app"], totalDomains: 1 })
    expect(written).toHaveLength(1)
    expect(written[0]?.value).toBe("lin_ok")
  })

  test("flags Windows App-Bound Encryption clearly and decrypts Windows AES-256-GCM cookies", () => {
    expect(() =>
      decodeWindowsWrappedKey(
        JSON.stringify({ os_crypt: { encrypted_key: "DPAPI", app_bound_encrypted_key: "QUJD" } }),
      ),
    ).toThrow(/App-Bound Encryption/)

    const gcmKey = Buffer.alloc(32, 0x42)
    const enc = encryptWinGcm("win_token", gcmKey, ".example.com")
    expect(decryptChromeCookieValue(enc, gcmKey, ".example.com", { platform: "win32", schemaVersion: 24 })).toBe(
      "win_token",
    )
  })
})

describe("Session cookie summary and clear", () => {
  test("summarizes domains without exposing values and clears cookies cleanly", async () => {
    let stored = [
      { domain: ".github.com", name: "secret", value: "never-exposed" },
      { domain: "github.com", name: "theme", value: "dark" },
      { domain: ".vercel.com", name: "auth", value: "tok" },
    ]
    let flushed = false
    const store = {
      async set() {},
      async get() {
        return stored
      },
      async flushStore() {
        flushed = true
      },
    }

    const summary = await summarizeSessionCookiesSafe(store)
    expect(summary).toEqual({ ok: true, count: 3, totalDomains: 2, domains: ["github.com", "vercel.com"] })
    expect(JSON.stringify(summary)).not.toContain("never-exposed")

    const cleared = await clearSessionCookiesSafe({
      cookies: store,
      async clearStorageData() {
        stored = []
      },
    })
    expect(cleared).toEqual({ ok: true, cleared: 3 })
    expect(flushed).toBe(true)
    const after = await summarizeSessionCookiesSafe(store)
    expect(after).toEqual({ ok: true, count: 0, totalDomains: 0, domains: [] })
  })
})
