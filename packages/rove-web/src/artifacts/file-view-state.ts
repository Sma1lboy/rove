import { keptMap } from "../lib/kept/kept-map.ts"
import { createStore } from "../store.ts"

export const fileViewKey = (taskId: string, path: string): string => `${taskId}\u0000${path}`

const keptSource = keptMap("rove.web.fileSource", 50, (raw): raw is 1 => raw === 1)
export const sourceShown = createStore<ReadonlySet<string>>(new Set(keptSource.keys()))

const keptEditing = keptMap("rove.web.fileEditing", 50, (raw): raw is 1 => raw === 1)
export const editorShown = createStore<ReadonlySet<string>>(new Set(keptEditing.keys()))

function put(shown: typeof sourceShown, kept: typeof keptSource, key: string, on: boolean): void {
  if (shown.get().has(key) === on) return
  const next = new Set(shown.get())
  if (on) {
    next.add(key)
    kept.set(key, 1)
  } else {
    next.delete(key)
    kept.delete(key)
  }
  shown.set(next)
}

export function showSource(key: string, on: boolean): void {
  put(editorShown, keptEditing, key, false)
  put(sourceShown, keptSource, key, on)
}

export const showEditor = (key: string): void => put(editorShown, keptEditing, key, true)

export const notesAsked = createStore<string | null>(null)
