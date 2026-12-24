import { readFileSync, rmSync } from "node:fs"
import { writeTextAtomicSync } from "@sma1lboy/rove-daemon/daemon/infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "@sma1lboy/rove-daemon/daemon/infra/owner-only.ts"
import { headlessBase } from "./live.ts"

interface FollowUp {
  readonly id: string
  readonly text: string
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
  submit: (text: string) => void,
  interrupt: () => void,
  path: string | null = null,
) {
  const waiting: FollowUp[] = path ? readKept(path) : []
  const known = new Set<string>(waiting.map((item) => item.id))
  const save = (): boolean => {
    try {
      if (path) keep(path, waiting)
      return true
    } catch {
      return false
    }
  }
  const drain = () => {
    if (busy()) return
    const next = waiting.shift()
    if (!next) return
    save()
    submit(next.text)
  }
  return {
    drain,
    add(id: string, text: string): boolean {
      if (known.has(id)) return true
      known.add(id)
      waiting.push({ id, text })
      const saved = save()
      drain()
      return saved
    },
    now(id: string) {
      const index = waiting.findIndex((item) => item.id === id)
      if (index < 0) return
      const [next] = waiting.splice(index, 1)
      if (next) waiting.unshift(next)
      save()
      interrupt()
    },
  }
}
