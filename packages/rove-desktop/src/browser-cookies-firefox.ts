import { type ImportedCookieRecord, withSqliteSnapshot } from "./browser-cookie-types"

const SAMESITE_NONE = 0
const SAMESITE_LAX = 1
const SAMESITE_STRICT = 2
const RAW_SAMESITE_MIN = 10
const RAW_SAMESITE_MAX = 14
const EXPIRY_MS_SCHEMA = 16

interface FirefoxCookieRow {
  readonly host: string
  readonly name: string
  readonly value: string
  readonly path: string
  readonly expiry: number | bigint | string | null
  readonly isSecure: number
  readonly isHttpOnly: number
  readonly sameSite: number | null
  readonly rawSameSite: number | null
}

function firefoxSameSite(value: number | null, rawValue: number | null): ImportedCookieRecord["sameSite"] {
  if (value === null || value === undefined) return "unspecified"
  if (value === SAMESITE_LAX && rawValue === SAMESITE_NONE) return "unspecified"
  if (value === SAMESITE_NONE) return "no_restriction"
  if (value === SAMESITE_LAX) return "lax"
  if (value === SAMESITE_STRICT) return "strict"
  return "unspecified"
}

export function firefoxExpiryToUnixSeconds(
  expiry: number | bigint | string | null | undefined,
  schemaVersion: number,
): number | undefined {
  if (expiry === null || expiry === undefined) return undefined
  const num = typeof expiry === "bigint" ? Number(expiry) : Number(expiry)
  if (!Number.isFinite(num) || num <= 0) return undefined
  return schemaVersion >= EXPIRY_MS_SCHEMA ? Math.floor(num / 1000) : Math.floor(num)
}

export function readFirefoxCookies(cookieDbPath: string): ImportedCookieRecord[] {
  return withSqliteSnapshot(cookieDbPath, (db) => {
    const versionRows = db.prepare("PRAGMA user_version").all() as Array<{ user_version?: number }>
    const schemaVersion = Number(versionRows[0]?.user_version ?? 0)
    const hasRawSameSite = schemaVersion >= RAW_SAMESITE_MIN && schemaVersion <= RAW_SAMESITE_MAX
    const sql = hasRawSameSite
      ? "SELECT host, name, value, path, CAST(expiry AS TEXT) AS expiry, isSecure, isHttpOnly, sameSite, rawSameSite FROM moz_cookies WHERE originAttributes = ''"
      : "SELECT host, name, value, path, CAST(expiry AS TEXT) AS expiry, isSecure, isHttpOnly, sameSite, NULL AS rawSameSite FROM moz_cookies WHERE originAttributes = ''"
    const rows = db.prepare(sql).all() as FirefoxCookieRow[]
    const out: ImportedCookieRecord[] = []
    for (const row of rows) {
      if (!row.host || !row.name) continue
      const expirationDate = firefoxExpiryToUnixSeconds(row.expiry, schemaVersion)
      out.push({
        hostKey: row.host,
        name: row.name,
        value: typeof row.value === "string" ? row.value : "",
        path: row.path?.startsWith("/") ? row.path : "/",
        secure: row.isSecure === 1,
        httpOnly: row.isHttpOnly === 1,
        sameSite: firefoxSameSite(row.sameSite, row.rawSameSite),
        ...(expirationDate !== undefined ? { expirationDate } : {}),
      })
    }
    return out
  })
}
