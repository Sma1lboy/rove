import { chmodSync, copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import type { ChromeCookieErrorCode } from "../browser-protocol"

export interface ImportedCookieRecord {
  readonly hostKey: string
  readonly name: string
  readonly value: string
  readonly path: string
  readonly secure: boolean
  readonly httpOnly: boolean
  readonly sameSite: "unspecified" | "no_restriction" | "lax" | "strict"
  readonly expirationDate?: number
}

export interface ReadOnlySqliteDb {
  prepare(sql: string): { all(...params: unknown[]): unknown[]; get?(...params: unknown[]): unknown }
  close(): void
}

interface NodeSqliteModule {
  DatabaseSync: new (path: string, opts?: { readOnly?: boolean }) => ReadOnlySqliteDb
}

export class BrowserCookieError extends Error {
  constructor(
    readonly code: ChromeCookieErrorCode,
    message: string,
  ) {
    super(message)
    this.name = "BrowserCookieError"
  }
}

export const isPermError = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null)?.code
  return code === "EACCES" || code === "EPERM"
}

export const isLockError = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null)?.code
  const msg = err instanceof Error ? err.message : String(err)
  return (
    code === "EBUSY" ||
    code === "ELOCKED" ||
    /database is locked|SQLITE_BUSY|SQLITE_LOCKED|resource busy|sharing violation/i.test(msg)
  )
}

export function withSqliteSnapshot<T>(
  dbPath: string,
  read: (db: ReadOnlySqliteDb) => T,
  opts?: { readonly prefix?: string },
): T {
  const tempDir = mkdtempSync(join(tmpdir(), opts?.prefix ?? "rove-browser-cookies-"))
  let db: ReadOnlySqliteDb | null = null
  try {
    chmodSync(tempDir, 0o700)
    const tempDb = join(tempDir, basename(dbPath) || "Cookies")
    try {
      copyFileSync(dbPath, tempDb)
    } catch (err) {
      if (isLockError(err)) {
        throw new BrowserCookieError("BROWSER_LOCKED", "Source browser cookie store is locked")
      }
      throw new BrowserCookieError(
        isPermError(err) ? "PERMISSION_DENIED" : "PROFILE_NOT_FOUND",
        err instanceof Error ? err.message : String(err),
      )
    }
    for (const suffix of ["-wal", "-shm"]) {
      if (!existsSync(`${dbPath}${suffix}`)) continue
      try {
        copyFileSync(`${dbPath}${suffix}`, `${tempDb}${suffix}`)
      } catch {}
    }
    const mod = process.getBuiltinModule?.("node:sqlite") as NodeSqliteModule | undefined
    if (!mod?.DatabaseSync) throw new BrowserCookieError("SQLITE_ERROR", "SQLite reader is unavailable")
    try {
      db = new mod.DatabaseSync(tempDb, { readOnly: true })
      return read(db)
    } catch (err) {
      if (err instanceof BrowserCookieError) throw err
      if (isLockError(err)) {
        throw new BrowserCookieError("BROWSER_LOCKED", "Source browser cookie database is locked")
      }
      throw new BrowserCookieError("SQLITE_ERROR", err instanceof Error ? err.message : String(err))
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
