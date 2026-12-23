import { readFileSync } from "node:fs"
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

function isItem(value: unknown): value is QueuedPrompt {
  const i = value as Partial<QueuedPrompt> | null
  return [i?.id, i?.taskId, i?.tabId, i?.text].every((field) => typeof field === "string") && typeof i?.at === "number"
}

export function loadQueue(path: string): QueueSnapshot {
  try {
    const saved = JSON.parse(readFileSync(path, "utf8")) as Partial<QueueSnapshot>
    if (!Array.isArray(saved.items) || !Array.isArray(saved.pasting)) throw new Error("not a prompt queue")
    const items = saved.items.filter(isItem)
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
  writeTextAtomicSync(path, `${JSON.stringify(snapshot)}\n`, OWNER_ONLY_FILE_MODE)
}
