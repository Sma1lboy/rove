import { t } from "../i18n/index.ts"
import { createStore } from "../store.ts"

export interface ArtifactNote {
  readonly id: string
  readonly where: string
  readonly body: string
}

const STORAGE_KEY = "rove.web.artifactNotes"
const MAX_KEYS = 50

function readStoredNotes(): Readonly<Record<string, readonly ArtifactNote[]>> {
  if (typeof localStorage === "undefined") return {}
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")
    if (!raw || typeof raw !== "object") return {}
    const out: Record<string, readonly ArtifactNote[]> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (!Array.isArray(v)) continue
      const items = v.filter(
        (n): n is ArtifactNote =>
          !!n &&
          typeof n === "object" &&
          typeof (n as ArtifactNote).id === "string" &&
          typeof (n as ArtifactNote).where === "string" &&
          typeof (n as ArtifactNote).body === "string",
      )
      if (items.length > 0) out[k] = items
    }
    return out
  } catch {
    return {}
  }
}

function writeStoredNotes(map: Readonly<Record<string, readonly ArtifactNote[]>>): void {
  if (typeof localStorage === "undefined") return
  try {
    const entries = Object.entries(map).slice(-MAX_KEYS)
    if (entries.length === 0) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {}
}

const initialNotes = readStoredNotes()
export const artifactNotes = createStore<Readonly<Record<string, readonly ArtifactNote[]>>>(initialNotes)

let seq = Object.values(initialNotes)
  .flat()
  .reduce((max, note) => {
    const n = Number(note.id)
    return Number.isFinite(n) && n > max ? n : max
  }, 0)
const keyOf = (taskId: string, path: string): string => `${taskId}\u0000${path}`

export const notesOf = (taskId: string, path: string): readonly ArtifactNote[] =>
  artifactNotes.get()[keyOf(taskId, path)] ?? []

function put(taskId: string, path: string, notes: readonly ArtifactNote[]): void {
  const { [keyOf(taskId, path)]: _, ...rest } = artifactNotes.get()
  const next = notes.length > 0 ? { ...rest, [keyOf(taskId, path)]: notes } : rest
  artifactNotes.set(next)
  writeStoredNotes(next)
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
