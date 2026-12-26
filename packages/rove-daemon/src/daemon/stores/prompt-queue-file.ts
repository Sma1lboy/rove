import { readFileSync } from "node:fs"
import { participantPrompt, readParticipantPrompt } from "../contracts/participant-contracts.ts"
import { writeTextAtomicSync } from "../infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"
import type { QueuedPrompt } from "./prompt-queue.ts"
import { salvageUnreadable } from "./store-salvage.ts"

export interface QueueSnapshot {
  readonly seq: number
  readonly items: readonly QueuedPrompt[]
  readonly pasting: readonly string[]
  readonly asking: readonly string[]
}

const EMPTY: QueueSnapshot = { seq: 1, items: [], pasting: [], asking: [] }

function isAuthor(value: unknown): boolean {
  if (value === undefined) return true
  if (!value || typeof value !== "object") return false
  const a = value as Record<string, unknown>
  return (
    typeof a.id === "string" &&
    a.id !== "" &&
    typeof a.name === "string" &&
    a.name !== "" &&
    (a.once === undefined || typeof a.once === "string")
  )
}

function isItem(value: unknown): value is QueuedPrompt {
  const i = value as Partial<QueuedPrompt> | null
  return (
    [i?.id, i?.taskId, i?.tabId, i?.text].every((field) => typeof field === "string") &&
    typeof i?.at === "number" &&
    isAuthor(i?.by)
  )
}

function wrapForDisk(item: QueuedPrompt): QueuedPrompt {
  return item.by ? { ...item, text: participantPrompt(item.by, item.text) } : item
}

function unwrapFromDisk(item: QueuedPrompt): QueuedPrompt {
  if (!item.by) return item
  const parsed = readParticipantPrompt(item.text)
  if (parsed && parsed.id === item.by.id && parsed.name === item.by.name) return { ...item, text: parsed.text }
  return item
}

export function loadQueue(path: string): QueueSnapshot {
  try {
    const saved = JSON.parse(readFileSync(path, "utf8")) as Partial<QueueSnapshot> & { restarts?: unknown }
    if (!Array.isArray(saved.items) || !Array.isArray(saved.pasting)) throw new Error("not a prompt queue")
    const restarts = Array.isArray(saved.restarts) ? saved.restarts : []
    const items = [...restarts, ...saved.items].filter(isItem).map(unwrapFromDisk)
    const used = items.map((item) => Number(/^q-(\d+)$/.exec(item.id)?.[1] ?? 0))
    return {
      seq: Math.max(Number(saved.seq) || 1, ...used.map((n) => n + 1)),
      items,
      pasting: saved.pasting,
      asking: saved.asking ?? [],
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      salvageUnreadable(path, "prompt-queue-load", err)
    }
    return EMPTY
  }
}

export function saveQueue(path: string, snapshot: QueueSnapshot): void {
  const items = snapshot.items.filter((item) => !item.restart).map(wrapForDisk)
  const restarts = snapshot.items.filter((item) => item.restart)
  writeTextAtomicSync(path, `${JSON.stringify({ ...snapshot, items, restarts })}\n`, OWNER_ONLY_FILE_MODE)
}
