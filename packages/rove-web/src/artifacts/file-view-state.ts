import { keptMap } from "../lib/kept/kept-map.ts"
import { createStore } from "../store.ts"

export const fileViewKey = (taskId: string, path: string): string => `${taskId}\u0000${path}`

const keptSource = keptMap("rove.web.fileSource", 50, (raw): raw is 1 => raw === 1)
export const sourceShown = createStore<ReadonlySet<string>>(new Set(keptSource.keys()))

const keptEditing = keptMap("rove.web.fileEditing", 50, (raw): raw is 1 => raw === 1)
export const editorShown = createStore<ReadonlySet<string>>(new Set(keptEditing.keys()))

function put(shown: typeof sourceShown, kept: typeof keptSource, key: string, on: boolean): void {
  if (!on) kept.delete(key)
  else if (kept.get(key) !== 1) kept.set(key, 1)
  if (shown.get().has(key) === on) return
  const next = new Set(shown.get())
  if (on) next.add(key)
  else next.delete(key)
  shown.set(next)
}

export function showSource(key: string, on: boolean): void {
  put(editorShown, keptEditing, key, false)
  put(sourceShown, keptSource, key, on)
}

export function showLine(key: string): void {
  put(editorShown, keptEditing, key, false)
  if (!sourceShown.get().has(key)) sourceShown.set(new Set(sourceShown.get()).add(key))
}

export function leaveLine(key: string): void {
  if (keptSource.get(key) !== 1) put(sourceShown, keptSource, key, false)
}

export const showEditor = (key: string): void => put(editorShown, keptEditing, key, true)

const keptDrawn = keptMap("rove.web.fileDrawn", 50, (raw): raw is 1 => raw === 1)
export const drawnShown = createStore<ReadonlySet<string>>(new Set(keptDrawn.keys()))
export const showDrawn = (key: string, on: boolean): void => put(drawnShown, keptDrawn, key, on)

export const notesAsked = createStore<string | null>(null)
