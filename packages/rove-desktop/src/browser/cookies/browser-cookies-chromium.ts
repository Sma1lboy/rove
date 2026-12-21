import { createDecipheriv, createHash } from "node:crypto"
import { join } from "node:path"
import { type ImportedCookieRecord, withSqliteSnapshot } from "./browser-cookie-types"
import {
  type CommandRunner,
  defaultRunCommand,
  deriveChromeKey,
  readLinuxSecret,
  readMacKeychainSecret,
  readWindowsChromiumKey,
} from "./browser-keychain"

const WEBKIT_OFFSET_SEC = 11_644_473_600
const WEBKIT_OFFSET_BIGINT = 11_644_473_600n
const CHROME_AES_IV = Buffer.alloc(16, 0x20)
const GCM_NONCE_LEN = 12
const GCM_TAG_LEN = 16
const SAME_SITE = ["no_restriction", "lax", "strict"] as const

interface ChromiumCookieRow {
  readonly host_key: string
  readonly name: string
  readonly value: string
  readonly encrypted_value: Uint8Array | Buffer | null
  readonly path: string
  readonly expires_utc: number | bigint | string | null
  readonly is_secure: number
  readonly is_httponly: number
  readonly samesite: number
  readonly top_frame_site_key: string
}

const toBuffer = (raw: Uint8Array | Buffer): Buffer =>
  Buffer.isBuffer(raw) ? raw : Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)

const encryptedPrefix = (raw: Uint8Array | Buffer | null): string | null =>
  raw && raw.length >= 3 ? toBuffer(raw).subarray(0, 3).toString("ascii") : null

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

function stripDomainHash(decrypted: Buffer, hostKey?: string, requireV24 = false): string | null {
  if (hostKey && decrypted.length >= 32) {
    const hostHash = createHash("sha256").update(hostKey).digest()
    if (decrypted.subarray(0, 32).equals(hostHash)) return decrypted.subarray(32).toString("utf8")
    if (requireV24) return null
  } else if (requireV24) {
    return null
  }
  return decrypted.toString("utf8")
}

export function decryptChromeCookieValue(
  encrypted: Uint8Array | Buffer,
  key: Buffer,
  hostKey?: string,
  opts?: { readonly platform?: NodeJS.Platform; readonly schemaVersion?: number },
): string | null {
  const buf = toBuffer(encrypted)
  if (buf.length < 3) return null
  const prefix = buf.subarray(0, 3).toString("ascii")
  const payload = buf.subarray(3)
  const requireV24 = (opts?.schemaVersion ?? 0) >= 24

  if (opts?.platform === "win32") {
    if (prefix !== "v10" || payload.length < GCM_NONCE_LEN + GCM_TAG_LEN) return null
    try {
      const nonce = payload.subarray(0, GCM_NONCE_LEN)
      const ciphertext = payload.subarray(GCM_NONCE_LEN, -GCM_TAG_LEN)
      const tag = payload.subarray(-GCM_TAG_LEN)
      const decipher = createDecipheriv("aes-256-gcm", key, nonce)
      decipher.setAuthTag(tag)
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
      return stripDomainHash(decrypted, hostKey, requireV24)
    } catch {
      return null
    }
  }

  if (prefix !== "v10" && prefix !== "v11") return null
  if (payload.length === 0 || payload.length % 16 !== 0) return null
  try {
    const decipher = createDecipheriv("aes-128-cbc", key, CHROME_AES_IV)
    const decrypted = Buffer.concat([decipher.update(payload), decipher.final()])
    return stripDomainHash(decrypted, hostKey, requireV24)
  } catch {
    return null
  }
}

function readChromiumRowsSnapshot(cookiesPath: string): {
  readonly rows: ChromiumCookieRow[]
  readonly schemaVersion: number
} {
  return withSqliteSnapshot(
    cookiesPath,
    (db) => {
      const tables = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'cookies'").all()
      if (tables.length === 0) return { rows: [], schemaVersion: 0 }
      let schemaVersion = 0
      try {
        const meta = db.prepare("SELECT value FROM meta WHERE key = 'version' LIMIT 1").all() as Array<{
          value?: unknown
        }>
        const parsed = Number(meta[0]?.value ?? 0)
        if (Number.isFinite(parsed) && parsed > 0) schemaVersion = parsed
      } catch {}
      const sql =
        schemaVersion >= 15
          ? "SELECT host_key, name, value, encrypted_value, path, CAST(expires_utc AS TEXT) AS expires_utc, is_secure, is_httponly, samesite, top_frame_site_key FROM cookies"
          : "SELECT host_key, name, value, encrypted_value, path, CAST(expires_utc AS TEXT) AS expires_utc, is_secure, is_httponly, samesite, '' AS top_frame_site_key FROM cookies"
      return { rows: db.prepare(sql).all() as ChromiumCookieRow[], schemaVersion }
    },
    { prefix: "rove-chrome-cookies-" },
  )
}

export async function readChromiumRecords(opts: {
  readonly cookieFile: string
  readonly rootDir: string
  readonly platform: NodeJS.Platform
  readonly keychainCandidates: readonly { readonly service: string; readonly account: string }[]
  readonly linuxSecretApp?: string
  readonly matchHost: (hostKey: string) => boolean
  readonly nowSeconds: number
  readonly runCommand?: CommandRunner
  readonly useNativeAddon?: boolean
}): Promise<{ readonly records: ImportedCookieRecord[]; readonly skipped: number }> {
  const { rows, schemaVersion } = readChromiumRowsSnapshot(opts.cookieFile)
  const candidates: Array<{ readonly row: ChromiumCookieRow; readonly expirationDate?: number }> = []
  let skipped = 0

  for (const row of rows) {
    if (!row.host_key || !row.name || !opts.matchHost(row.host_key)) continue
    if (row.top_frame_site_key) {
      skipped++
      continue
    }
    const expirationDate = chromeTimeToUnixSeconds(row.expires_utc)
    if (expirationDate !== undefined && expirationDate <= opts.nowSeconds) {
      skipped++
      continue
    }
    candidates.push({ row, expirationDate })
  }
  if (candidates.length === 0) return { records: [], skipped }

  const runCommand = opts.runCommand ?? defaultRunCommand
  const needsEncrypted = candidates.some(
    ({ row }) => !row.value && row.encrypted_value && row.encrypted_value.length > 0,
  )
  let v10Key: Buffer | null = null
  let v11Key: Buffer | null | undefined
  let emptyLinuxKey: Buffer | null = null
  let winGcmKey: Buffer | null = null

  if (needsEncrypted) {
    if (opts.platform === "win32") {
      winGcmKey = await readWindowsChromiumKey(join(opts.rootDir, "Local State"), runCommand)
    } else if (candidates.some(({ row }) => !row.value && encryptedPrefix(row.encrypted_value) === "v10")) {
      const password =
        opts.platform === "darwin"
          ? await readMacKeychainSecret(opts.keychainCandidates, {
              runCommand: opts.runCommand,
              useNativeAddon: opts.useNativeAddon,
            })
          : "peanuts"
      v10Key = deriveChromeKey(password, opts.platform)
      if (opts.platform === "linux") emptyLinuxKey = deriveChromeKey("", "linux")
    }
  }

  const records: ImportedCookieRecord[] = []
  for (const { row, expirationDate } of candidates) {
    let value: string | null = null
    if (typeof row.value === "string" && row.value.length > 0) {
      value = row.value
    } else if (!row.encrypted_value || row.encrypted_value.length === 0) {
      value = ""
    } else if (opts.platform === "win32" && winGcmKey) {
      value = decryptChromeCookieValue(row.encrypted_value, winGcmKey, row.host_key, {
        platform: "win32",
        schemaVersion,
      })
    } else {
      const prefix = encryptedPrefix(row.encrypted_value)
      if (prefix === "v10" && v10Key) {
        value =
          decryptChromeCookieValue(row.encrypted_value, v10Key, row.host_key, { schemaVersion }) ??
          (emptyLinuxKey
            ? decryptChromeCookieValue(row.encrypted_value, emptyLinuxKey, row.host_key, { schemaVersion })
            : null)
      } else if (prefix === "v11" && opts.platform === "linux") {
        if (v11Key === undefined) {
          const secret = opts.linuxSecretApp ? await readLinuxSecret(opts.linuxSecretApp, runCommand) : null
          v11Key = secret ? deriveChromeKey(secret, "linux") : null
          if (!emptyLinuxKey) emptyLinuxKey = deriveChromeKey("", "linux")
        }
        value =
          (v11Key ? decryptChromeCookieValue(row.encrypted_value, v11Key, row.host_key, { schemaVersion }) : null) ??
          (emptyLinuxKey
            ? decryptChromeCookieValue(row.encrypted_value, emptyLinuxKey, row.host_key, { schemaVersion })
            : null)
      }
    }
    if (value === null) {
      skipped++
      continue
    }
    records.push({
      hostKey: row.host_key,
      name: row.name,
      value,
      path: row.path?.startsWith("/") ? row.path : "/",
      secure: Boolean(row.is_secure),
      httpOnly: Boolean(row.is_httponly),
      sameSite: SAME_SITE[row.samesite] ?? "unspecified",
      ...(expirationDate !== undefined ? { expirationDate } : {}),
    })
  }
  return { records, skipped }
}
