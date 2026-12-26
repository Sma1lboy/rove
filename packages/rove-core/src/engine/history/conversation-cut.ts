import { randomUUID } from "node:crypto"
import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { withoutEngineNotes } from "../../bots/quiet.ts"
import { isObject } from "../../lib/pure/is-object.ts"
import type { Message } from "../../types/engine.ts"

const NEWLINE = 10

export interface CutPoint {
  readonly at: number
  readonly prompt: string
  readonly keep: Buffer | null
}

export interface NewFolder {
  readonly cwd: string
  readonly from: readonly string[]
  readonly to: string
}

export interface ConversationCutter {
  find(sessionId: string, ref: string, after?: string): Promise<CutPoint | null>
  whole(sessionId: string): Promise<Buffer | null>
  save(sessionId: string, keep: Buffer, folder?: NewFolder): Promise<string>
}

export interface JsonlRecord {
  readonly start: number
  readonly end: number
  readonly value: Record<string, unknown>
}

export function recordAt(raw: Buffer, offset: number): JsonlRecord | null {
  const start = offset === 0 ? 0 : raw.lastIndexOf(NEWLINE, offset - 1) + 1
  const newline = raw.indexOf(NEWLINE, offset)
  const end = newline < 0 ? raw.length : newline + 1
  try {
    const value: unknown = JSON.parse(raw.toString("utf8", start, end))
    return isObject(value) ? { start, end, value } : null
  } catch {
    return null
  }
}

export function* recordsWith(raw: Buffer, text: string, from = 0): Generator<JsonlRecord> {
  for (let at = raw.indexOf(text, from); at >= 0; ) {
    const record = recordAt(raw, at)
    if (record) yield record
    const next = record?.end ?? at + text.length
    at = next >= raw.length ? -1 : raw.indexOf(text, next)
  }
}

export function pointAt(messages: readonly Message[], ref: string, keep: Buffer | null): CutPoint | null {
  const message = messages.find((m) => m.ref === ref)
  if (!message) return null
  const prompt = withoutEngineNotes(message.blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n"))
  return { at: Date.parse(message.timestamp), prompt, keep }
}

export const readWhole = (file: string): Promise<Buffer> => readFile(file)

export async function wholeRecords(file: string | undefined): Promise<Buffer | null> {
  if (!file) return null
  const raw = await readWhole(file)
  return raw.subarray(0, raw.lastIndexOf(NEWLINE) + 1)
}

const SEALED = ["signature", "encrypted_content"]
const SEALS = /"(?:signature|encrypted_content)":"/
const inJson = (text: string): string => JSON.stringify(text).slice(1, -1)
const literal = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")

function renamer({ from, to }: NewFolder, written: (text: string) => string): (text: string) => string {
  const old = [...new Set(from)].sort((a, b) => b.length - a.length).map((dir) => literal(written(dir)))
  const path = new RegExp(`(?:${old.join("|")})(?![\\w-]|\\.\\w)`, "g")
  return (text) => text.replace(path, () => written(to))
}

function aroundSeals(value: unknown, rename: (text: string) => string): unknown {
  if (typeof value === "string") return rename(value)
  if (Array.isArray(value)) return value.map((item) => aroundSeals(item, rename))
  if (!isObject(value)) return value
  if (typeof value.type === "string" && SEALED.some((key) => typeof value[key] === "string")) return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [rename(key), aroundSeals(item, rename)]))
}

export function inFolder(raw: Buffer, folder: NewFolder | undefined): Buffer {
  if (!folder) return raw
  const [inLine, inValue] = [renamer(folder, inJson), renamer(folder, (text) => text)]
  const lines = raw.toString("utf8").split("\n")
  const moved = lines.map((line) => {
    if (!SEALS.test(line)) return inLine(line)
    try {
      return JSON.stringify(aroundSeals(JSON.parse(line), inValue))
    } catch {
      return line
    }
  })
  return Buffer.from(moved.join("\n"))
}

export async function saveBeside(file: string, dest: string, data: Buffer): Promise<void> {
  await mkdir(dirname(dest), { recursive: true })
  await writeFile(dest, data, { flag: "wx", mode: (await stat(file)).mode & 0o777 })
}

export function timeOrderedId(now: number = Date.now()): string {
  const time = now.toString(16).padStart(12, "0")
  return `${time.slice(0, 8)}-${time.slice(8)}-7${randomUUID().slice(15)}`
}
