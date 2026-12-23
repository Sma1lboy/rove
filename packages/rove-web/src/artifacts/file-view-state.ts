import { keptMap } from "../lib/kept/kept-map.ts"
import { createStore } from "../store.ts"

export const fileViewKey = (taskId: string, path: string): string => `${taskId}\u0000${path}`

const keptSource = keptMap("rove.web.fileSource", 50, (raw): raw is 1 => raw === 1)
export const sourceShown = createStore<ReadonlySet<string>>(new Set(keptSource.keys()))

export function showSource(key: string, on: boolean): void {
  const next = new Set(sourceShown.get())
  if (on) {
    next.add(key)
    keptSource.set(key, 1)
  } else {
    next.delete(key)
    keptSource.delete(key)
  }
  sourceShown.set(next)
}

export const notesAsked = createStore<string | null>(null)
