import { randomUUID } from "node:crypto"
import { type DiskText, EDIT_MAX_BYTES, TextFileError } from "./text-file.ts"

const KEPT_MS = 5 * 60_000
const MOST_AT_ONCE = 4

interface Staged {
  readonly parts: string[]
  length: number
  timer?: ReturnType<typeof setTimeout>
}

const waiting = new Map<string, Staged>()

function drop(id: string): void {
  clearTimeout(waiting.get(id)?.timer)
  waiting.delete(id)
}

function open(): string {
  for (const id of waiting.keys()) if (waiting.size >= MOST_AT_ONCE) drop(id)
  const id = randomUUID()
  waiting.set(id, { parts: [], length: 0 })
  return id
}

function append(id: string, offset: number, text: string): Staged {
  const staged = waiting.get(id)
  if (!staged) throw new TextFileError("STAGED_GONE", "the parts sent before are gone; send the text again")
  if (staged.length !== offset) {
    drop(id)
    throw new TextFileError("STAGED_GONE", `the text stands at ${staged.length}, not ${offset}; send it again`)
  }
  staged.parts.push(text)
  staged.length += text.length
  if (staged.length <= EDIT_MAX_BYTES) return staged
  drop(id)
  throw new TextFileError("TOO_LARGE", `the text is over ${EDIT_MAX_BYTES} bytes`)
}

export function stageText(id: string | undefined, offset: number, text: string): { staged: string } {
  const at = id ?? open()
  const staged = append(at, offset, text)
  clearTimeout(staged.timer)
  staged.timer = setTimeout(() => drop(at), KEPT_MS)
  staged.timer.unref?.()
  return { staged: at }
}

export function takeStaged(id: string, offset: number, last: string): string {
  const { parts } = append(id, offset, last)
  drop(id)
  return parts.join("")
}

const READ_KEPT_MS = 2 * 60_000
const MOST_READ = 2
const beingRead = new Map<string, { readonly disk: DiskText; readonly timer: ReturnType<typeof setTimeout> }>()

export const textBeingRead = (key: string): DiskText | undefined => beingRead.get(key)?.disk

export function doneReading(key: string): void {
  clearTimeout(beingRead.get(key)?.timer)
  beingRead.delete(key)
}

export function keepReading(key: string, disk: DiskText): void {
  doneReading(key)
  for (const oldest of beingRead.keys()) if (beingRead.size >= MOST_READ) doneReading(oldest)
  const timer = setTimeout(() => doneReading(key), READ_KEPT_MS)
  timer.unref?.()
  beingRead.set(key, { disk, timer })
}
