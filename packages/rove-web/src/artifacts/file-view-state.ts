import { createStore } from "../store.ts"

export const fileViewKey = (taskId: string, path: string): string => `${taskId}\u0000${path}`

export const sourceShown = createStore<ReadonlySet<string>>(new Set())

export function showSource(key: string, on: boolean): void {
  const next = new Set(sourceShown.get())
  if (on) next.add(key)
  else next.delete(key)
  sourceShown.set(next)
}

export const notesAsked = createStore<string | null>(null)
