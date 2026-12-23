import { randomUUID } from "node:crypto"
import { readFile, stat, writeFile } from "node:fs/promises"
import { isObject } from "../../lib/pure/is-object.ts"
import type { Message } from "../../types/engine.ts"

const NEWLINE = 10

export interface CutPoint {
  readonly at: number
  readonly prompt: string
  readonly keep: Buffer | null
}

export interface ConversationCutter {
  find(sessionId: string, ref: string): Promise<CutPoint | null>
  save(sessionId: string, keep: Buffer): Promise<string>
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
  const prompt = message.blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n")
  return { at: Date.parse(message.timestamp), prompt, keep }
}

export const readWhole = (file: string): Promise<Buffer> => readFile(file)

export async function saveBeside(file: string, dest: string, data: Buffer): Promise<void> {
  await writeFile(dest, data, { flag: "wx", mode: (await stat(file)).mode & 0o777 })
}

export function timeOrderedId(now: number = Date.now()): string {
  const time = now.toString(16).padStart(12, "0")
  return `${time.slice(0, 8)}-${time.slice(8)}-7${randomUUID().slice(15)}`
}
