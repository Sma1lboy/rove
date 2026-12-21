import { closeSync, existsSync, openSync, readFileSync } from "node:fs"
import type { ImportedCookieRecord } from "./browser-cookie-types"
import { BrowserCookieError } from "./browser-cookie-types"

const APPLE_EPOCH_OFFSET_SEC = 978_307_200
const PAGE_HEADER_BYTES = 12
const RECORD_HEADER_BYTES = 56
const FLAG_SECURE = 0x1
const FLAG_HTTP_ONLY = 0x4

function readCString(buf: Buffer, start: number): string {
  const end = buf.indexOf(0, start)
  return buf.toString("utf8", start, end === -1 ? buf.length : end)
}

export function isTccPermissionError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code
  return code === "EPERM"
}

export function isSafariCookieJarDenied(cookiePath: string): boolean {
  if (!existsSync(cookiePath)) return false
  let fd: number | null = null
  try {
    fd = openSync(cookiePath, "r")
    return false
  } catch (err) {
    return isTccPermissionError(err)
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {}
    }
  }
}

export function canReadSafariCookieJar(cookiePath: string): boolean {
  if (!existsSync(cookiePath)) return false
  let fd: number | null = null
  try {
    fd = openSync(cookiePath, "r")
    return true
  } catch {
    return false
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {}
    }
  }
}

export function parseSafariBinaryCookies(buffer: Buffer): ImportedCookieRecord[] {
  if (buffer.length < 8 || buffer.toString("latin1", 0, 4) !== "cook") {
    throw new BrowserCookieError("READ_FAILED", "Invalid Safari Cookies.binarycookies header")
  }
  const pageCount = buffer.readUInt32BE(4)
  if (8 + pageCount * 4 > buffer.length) {
    throw new BrowserCookieError("READ_FAILED", "Truncated Safari cookie page table")
  }
  const pageSizes: number[] = []
  for (let i = 0; i < pageCount; i++) {
    pageSizes.push(buffer.readUInt32BE(8 + i * 4))
  }

  const cookies: ImportedCookieRecord[] = []
  let pageStart = 8 + pageCount * 4
  for (const pageSize of pageSizes) {
    if (pageSize < PAGE_HEADER_BYTES || pageStart + pageSize > buffer.length) {
      throw new BrowserCookieError("READ_FAILED", "Truncated Safari cookie page")
    }
    const page = buffer.subarray(pageStart, pageStart + pageSize)
    pageStart += pageSize

    const cookieCount = page.readUInt32LE(4)
    const tableEnd = PAGE_HEADER_BYTES + cookieCount * 4
    if (tableEnd > page.length) {
      throw new BrowserCookieError("READ_FAILED", "Truncated Safari cookie offset table")
    }
    const accepted: Array<readonly [number, number]> = []
    for (let i = 0; i < cookieCount; i++) {
      const start = page.readUInt32LE(8 + i * 4)
      if (start < tableEnd || start + RECORD_HEADER_BYTES > page.length) {
        throw new BrowserCookieError("READ_FAILED", "Invalid Safari cookie record offset")
      }
      const recordSize = page.readUInt32LE(start)
      const end = start + recordSize
      if (recordSize < RECORD_HEADER_BYTES || end > page.length || accepted.some(([a, b]) => start < b && end > a)) {
        throw new BrowserCookieError("READ_FAILED", "Overlapping or truncated Safari cookie record")
      }
      accepted.push([start, end])
      const rec = page.subarray(start, end)
      const flags = rec.readUInt32LE(8)
      const urlOff = rec.readUInt32LE(16)
      const nameOff = rec.readUInt32LE(20)
      const pathOff = rec.readUInt32LE(24)
      const valOff = rec.readUInt32LE(28)
      const expiry = rec.readDoubleLE(40)
      if ([urlOff, nameOff, pathOff, valOff].some((o) => o < RECORD_HEADER_BYTES || o >= rec.length)) {
        throw new BrowserCookieError("READ_FAILED", "Invalid Safari cookie string offset")
      }
      const hostKey = readCString(rec, urlOff)
      const name = readCString(rec, nameOff)
      const path = readCString(rec, pathOff) || "/"
      const value = readCString(rec, valOff)
      if (!hostKey || !name) continue

      const secure = (flags & FLAG_SECURE) !== 0
      const expirationDate = expiry > 0 ? Math.floor(expiry) + APPLE_EPOCH_OFFSET_SEC : undefined
      cookies.push({
        hostKey,
        name,
        value,
        path,
        secure,
        httpOnly: (flags & FLAG_HTTP_ONLY) !== 0,
        sameSite: "lax",
        ...(expirationDate !== undefined ? { expirationDate } : {}),
      })
    }
  }

  const trailer = buffer.length - pageStart
  const validTrailer =
    trailer === 0 || trailer === 8 || (trailer >= 12 && trailer === 8 + 4 + buffer.readUInt32BE(pageStart + 8))
  if (!validTrailer) {
    throw new BrowserCookieError("READ_FAILED", "Invalid Safari cookie file trailer")
  }
  return cookies
}

export function readSafariCookies(cookiePath: string): ImportedCookieRecord[] {
  let raw: Buffer
  try {
    raw = readFileSync(cookiePath)
  } catch (err) {
    if (isTccPermissionError(err)) {
      throw new BrowserCookieError(
        "NEEDS_FULL_DISK_ACCESS",
        "Grant Rove Full Disk Access in System Settings → Privacy & Security to read Safari cookies",
      )
    }
    const code = (err as { code?: unknown } | null)?.code
    if (code === "EACCES") {
      throw new BrowserCookieError("PERMISSION_DENIED", "Permission denied reading Safari cookies")
    }
    throw new BrowserCookieError("READ_FAILED", err instanceof Error ? err.message : String(err))
  }
  return parseSafariBinaryCookies(raw)
}
