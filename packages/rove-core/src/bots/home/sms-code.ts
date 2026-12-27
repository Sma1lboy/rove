import { closeSync, openSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { type ReadOnlyDb, openReadOnlySqlite } from "../../engine/history/sqlite-readonly.ts"

export const SMS_CODES_KEY = "bots.smsCodes"
export const SMS_WINDOW_MS = 10 * 60_000
const OLD_MS = 14 * 86_400_000
const APPLE_EPOCH_MS = 978_307_200_000

export type SmsBlocked = "unsupported" | "no-messages" | "no-permission"
export interface SmsCode {
  readonly code: string
  readonly sender: string
  readonly at: string
}

export const messagesDb = (home = homedir()): string => join(home, "Library", "Messages", "chat.db")

export function smsBlocked(path = messagesDb(), platform: string = process.platform): SmsBlocked | null {
  if (platform !== "darwin") return "unsupported"
  try {
    closeSync(openSync(path, "r"))
    return null
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? "no-messages" : "no-permission"
  }
}

async function query(path: string, sql: string, ...params: unknown[]): Promise<Record<string, unknown>[]> {
  const db: ReadOnlyDb | null = await openReadOnlySqlite(path)
  if (!db) throw new Error("the Messages database could not be opened")
  try {
    return db.prepare(sql).all(...params) as Record<string, unknown>[]
  } finally {
    db.close()
  }
}

const toMs = (seconds: unknown): number => APPLE_EPOCH_MS + Number(seconds) * 1000

export async function newestMessage(
  path = messagesDb(),
  now = Date.now(),
): Promise<{ at: string; old: boolean } | null> {
  const [row] = await query(path, "SELECT MAX(date) / 1000000000 AS at FROM message WHERE is_from_me = 0")
  if (row?.at === null || row?.at === undefined) return null
  const at = toMs(row.at)
  return { at: new Date(at).toISOString(), old: now - at > OLD_MS }
}

export function bodyText(blob: Uint8Array): string {
  const buf = Buffer.from(blob)
  const name = buf.indexOf("NSString")
  const plus = name < 0 ? -1 : buf.indexOf(0x2b, name)
  if (plus < 0 || plus + 2 > buf.length) return ""
  const size = buf[plus + 1] as number
  const [from, length] =
    size === 0x81 && plus + 4 <= buf.length
      ? [plus + 4, buf.readUInt16LE(plus + 2)]
      : size === 0x82 && plus + 6 <= buf.length
        ? [plus + 6, buf.readUInt32LE(plus + 2)]
        : [plus + 2, size]
  return buf.toString("utf8", from, from + length)
}

const WORDS =
  /验证码|校验码|动态码|动态密码|驗證碼|認証|認證碼|確認コード|인증|\b(?:code|otp|passcode|pin|código|codigo|codice)\b/giu
const DIGITS = /(?<![\d.,:/¥$€£+]|\d-)(\d{3}[- ]\d{3}|\d{4,8})(?![\d:/]|[.,-]\d)/g

export function codeIn(text: string): string | null {
  const bound = /(?:^|\n)@\S+ #([A-Za-z0-9]{4,10})(?:\s|$)/.exec(text)
  if (bound) return bound[1] as string
  const words = [...text.matchAll(WORDS)].map((m) => [m.index, m.index + m[0].length] as const)
  if (words.length === 0) return null
  const far = (m: RegExpExecArray): number =>
    Math.min(...words.map(([from, to]) => (m.index >= to ? m.index - to : from - (m.index + m[0].length))))
  const best = [...text.matchAll(DIGITS)].sort((a, b) => far(a) - far(b))[0]
  return best ? (best[1] as string).replace(/[- ]/g, "") : null
}

export async function smsCode(since: number, from?: string, path = messagesDb()): Promise<SmsCode | null> {
  const rows = await query(
    path,
    `SELECT m.text, m.attributedBody AS body, m.date / 1000000000 AS at, h.id AS sender
     FROM message m LEFT JOIN handle h ON h.ROWID = m.handle_id
     WHERE m.is_from_me = 0 AND m.date >= ? ORDER BY m.date DESC LIMIT 20`,
    Math.floor((since - APPLE_EPOCH_MS) / 1000) * 1_000_000_000,
  )
  const found = rows.flatMap((row) => {
    const text = typeof row.text === "string" && row.text ? row.text : row.body ? bodyText(row.body as Uint8Array) : ""
    const code = codeIn(text)
    const sender = String(row.sender ?? "")
    const named = !!from && `${sender}\n${text}`.toLowerCase().includes(from.toLowerCase())
    return code ? [{ named, found: { code, sender, at: new Date(toMs(row.at)).toISOString() } }] : []
  })
  return (found.find((row) => row.named) ?? found[0])?.found ?? null
}
