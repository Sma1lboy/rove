import { promisify } from "node:util"
import { gzip } from "node:zlib"
import { type PackedRows, type RowLists, takeApart } from "./rows.ts"

const LEAST_BYTES = 8 * 1024
const zip = promisify(gzip)

export async function packRows<T extends RowLists>(reply: T): Promise<T | (Omit<T, keyof RowLists> & PackedRows)> {
  const { tasks, archived, ...rest } = reply
  const { plain, words } = takeApart({ ...(tasks ? { tasks } : {}), ...(archived ? { archived } : {}) })
  const text = JSON.stringify(plain)
  if (text.length < LEAST_BYTES) return reply
  const raw = Buffer.from(text)
  const gz = await zip(raw)
  return { ...rest, packed: { gz: gz.toString("base64"), size: raw.byteLength, words } }
}
