import { t } from "../i18n/index.ts"
import { keptLists } from "../lib/kept/kept-lists.ts"

export interface ArtifactNote {
  readonly id: string
  readonly where: string
  readonly body: string
}

const isNote = (raw: unknown): raw is ArtifactNote => {
  const note = raw as Partial<ArtifactNote> | null
  return typeof note?.id === "string" && typeof note.where === "string" && typeof note.body === "string"
}

const kept = keptLists("rove.web.artifactNotes", isNote)
export const artifactNotes = kept.store

const keyOf = (taskId: string, path: string): string => `${taskId}\u0000${path}`

export const notesOf = (taskId: string, path: string): readonly ArtifactNote[] => kept.of(keyOf(taskId, path))

type Change = (notes: readonly ArtifactNote[]) => readonly ArtifactNote[]
const change = (taskId: string, path: string, next: Change): void => kept.change(keyOf(taskId, path), next)

export function addNote(taskId: string, path: string, where: string, body: string): boolean {
  if (!body.trim()) return false
  change(taskId, path, (notes) => [...notes, { id: kept.nextId(), where: where.trim(), body: body.trim() }])
  return true
}

export function editNote(taskId: string, path: string, id: string, where: string, body: string): boolean {
  if (!body.trim()) return false
  change(taskId, path, (notes) => notes.map((n) => (n.id === id ? { id, where: where.trim(), body: body.trim() } : n)))
  return true
}

export const dropNote = (taskId: string, path: string, id: string): void =>
  change(taskId, path, (notes) => notes.filter((n) => n.id !== id))

export const clearNotes = (taskId: string, path: string): void => change(taskId, path, () => [])

export function reviewMessage(path: string, notes: readonly ArtifactNote[]): string | null {
  if (notes.length === 0) return null
  const items = notes.map((n, i) => {
    const body = n.body.replace(/\n/g, "\n   ")
    return `${i + 1}. ${n.where ? `[${n.where}] ` : ""}${body}`
  })
  return [t("artifactNotes.message", { path, count: notes.length }), ...items].join("\n")
}
