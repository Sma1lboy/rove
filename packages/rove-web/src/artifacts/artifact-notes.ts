import { t } from "../i18n/index.ts"
import { createStore } from "../store.ts"

export interface ArtifactNote {
  readonly id: string
  readonly where: string
  readonly body: string
}

export const artifactNotes = createStore<Readonly<Record<string, readonly ArtifactNote[]>>>({})

let seq = 0
const keyOf = (taskId: string, path: string): string => `${taskId}\u0000${path}`

export const notesOf = (taskId: string, path: string): readonly ArtifactNote[] =>
  artifactNotes.get()[keyOf(taskId, path)] ?? []

function put(taskId: string, path: string, notes: readonly ArtifactNote[]): void {
  const { [keyOf(taskId, path)]: _, ...rest } = artifactNotes.get()
  artifactNotes.set(notes.length > 0 ? { ...rest, [keyOf(taskId, path)]: notes } : rest)
}

export function addNote(taskId: string, path: string, where: string, body: string): boolean {
  if (!body.trim()) return false
  put(taskId, path, [...notesOf(taskId, path), { id: String(++seq), where: where.trim(), body: body.trim() }])
  return true
}

export function editNote(taskId: string, path: string, id: string, where: string, body: string): boolean {
  if (!body.trim()) return false
  put(
    taskId,
    path,
    notesOf(taskId, path).map((n) => (n.id === id ? { id, where: where.trim(), body: body.trim() } : n)),
  )
  return true
}

export const dropNote = (taskId: string, path: string, id: string): void =>
  put(
    taskId,
    path,
    notesOf(taskId, path).filter((n) => n.id !== id),
  )

export const clearNotes = (taskId: string, path: string): void => put(taskId, path, [])

export function reviewMessage(path: string, notes: readonly ArtifactNote[]): string | null {
  if (notes.length === 0) return null
  const items = notes.map((n, i) => {
    const body = n.body.replace(/\n/g, "\n   ")
    return `${i + 1}. ${n.where ? `[${n.where}] ` : ""}${body}`
  })
  return [t("artifactNotes.message", { path, count: notes.length }), ...items].join("\n")
}
