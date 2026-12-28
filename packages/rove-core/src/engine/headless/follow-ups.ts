import { readFileSync, rmSync } from "node:fs"
import { writeTextAtomicSync } from "@sma1lboy/rove-daemon/daemon/infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "@sma1lboy/rove-daemon/daemon/infra/owner-only.ts"
import { headlessBase } from "./live.ts"

export interface FollowUp {
  readonly id: string
  readonly text: string
}

export interface WaitingFollowUp extends FollowUp {
  readonly sending?: true
}

export type FollowUpNow = "now" | "sending" | "missing"
export type FollowUpCancel = { readonly ok: true } | { readonly ok: false; readonly reason: "not-found" | "sending" }

export interface FollowUpQueue {
  drain(): void
  waiting(): readonly WaitingFollowUp[]
  add(id: string, text: string): boolean
  now(id: string): FollowUpNow
  cancel(id: string): FollowUpCancel
  unlock(): void
  stop(): void
}

export const followUpsPath = (taskId: string, tabId: string, homeDir?: string): string =>
  `${headlessBase(taskId, tabId, homeDir)}.follow-ups`

function readKept(path: string): FollowUp[] {
  try {
    const kept = JSON.parse(readFileSync(path, "utf8")) as Partial<FollowUp>[]
    return kept.filter((item): item is FollowUp => typeof item?.id === "string" && typeof item.text === "string")
  } catch {
    return []
  }
}

function keep(path: string, waiting: readonly FollowUp[]): void {
  if (waiting.length === 0) rmSync(path, { force: true })
  else writeTextAtomicSync(path, JSON.stringify(waiting), OWNER_ONLY_FILE_MODE)
}

export const keepsFollowUp = (path: string, id: string): boolean => readKept(path).some((item) => item.id === id)

export function takeFollowUp(path: string, id: string): boolean {
  const kept = readKept(path)
  const left = kept.filter((item) => item.id !== id)
  if (left.length === kept.length) return false
  keep(path, left)
  return true
}

export function followUps(
  busy: () => boolean,
  submit: (text: string, id: string) => void,
  interrupt: () => void,
  path: string | null = null,
  changed?: (waiting: readonly WaitingFollowUp[]) => void,
): FollowUpQueue {
  const waiting: FollowUp[] = path ? readKept(path) : []
  const known = new Set<string>(waiting.map((item) => item.id))
  const sending = new Set<string>()
  let stopped = false
  const view = (): readonly WaitingFollowUp[] =>
    waiting.map((item) => ({ ...item, ...(sending.has(item.id) ? { sending: true as const } : {}) }))
  const tell = (): void => changed?.(view())
  const save = (): boolean => {
    try {
      if (path) keep(path, waiting)
      return true
    } catch {
      return false
    }
  }
  const drain = () => {
    if (stopped || busy()) return
    const next = waiting.shift()
    if (!next) return
    sending.delete(next.id)
    save()
    tell()
    submit(next.text, next.id)
  }
  const moveFront = (index: number): void => {
    const [next] = waiting.splice(index, 1)
    if (next) waiting.unshift(next)
  }
  tell()
  return {
    drain,
    waiting: view,
    add(id: string, text: string): boolean {
      if (known.has(id)) return true
      known.add(id)
      waiting.push({ id, text })
      const saved = save()
      drain()
      tell()
      return saved
    },
    now(id: string): FollowUpNow {
      const index = waiting.findIndex((item) => item.id === id)
      if (index < 0) return "missing"
      if (sending.has(id)) return "sending"
      if (!busy()) {
        if (index > 0) moveFront(index)
        drain()
        return "now"
      }
      moveFront(index)
      sending.add(id)
      save()
      tell()
      interrupt()
      return "now"
    },
    cancel(id: string): FollowUpCancel {
      const index = waiting.findIndex((item) => item.id === id)
      if (index < 0) return { ok: false, reason: "not-found" }
      if (sending.has(id)) return { ok: false, reason: "sending" }
      waiting.splice(index, 1)
      save()
      tell()
      return { ok: true }
    },
    unlock(): void {
      if (sending.size === 0) return
      sending.clear()
      tell()
    },
    stop(): void {
      stopped = true
    },
  }
}
