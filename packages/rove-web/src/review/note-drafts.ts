import { createStore } from "../store.ts"
import { REVIEW_NOTES_DRAFT, getDraft, setDraft } from "../terminal/composer/term-drafts.ts"
import type { NotePlace } from "./review-notes.ts"

export interface NoteDraft extends NotePlace {
  readonly key: string
  readonly taskId: string
  readonly noteId?: string
  readonly from: string
  readonly closed?: true
}

const MAX_KEPT = 100

export function revealNoteBox(field: Pick<Element, "closest">): void {
  field.closest("[data-note-box]")?.scrollIntoView({ block: "nearest" })
}

const texts = new Map<string, string>()
export const noteDrafts = createStore<readonly NoteDraft[]>([])

export const draftText = (draft: NoteDraft): string => texts.get(draft.key) ?? draft.from

export const draftTouched = (draft: NoteDraft): boolean => {
  const text = draftText(draft)
  return text.trim() !== "" && text !== draft.from
}

function save(): void {
  const kept = noteDrafts.get().filter(draftTouched).slice(-MAX_KEPT)
  const text = JSON.stringify(kept.map((draft) => ({ ...draft, text: draftText(draft) })))
  setDraft(REVIEW_NOTES_DRAFT, kept.length === 0 ? "" : text)
}

const readable = (raw: unknown): raw is NoteDraft & { readonly text: string } => {
  if (!raw || typeof raw !== "object") return false
  const d = raw as Record<string, unknown>
  return [d.key, d.taskId, d.filePath, d.from, d.text].every((v) => typeof v === "string") && Number.isInteger(d.line)
}

export function restoreNoteDrafts(): void {
  texts.clear()
  let kept: unknown = null
  try {
    kept = JSON.parse(getDraft(REVIEW_NOTES_DRAFT) || "[]")
  } catch {}
  noteDrafts.set(
    (Array.isArray(kept) ? kept : []).filter(readable).map(({ text, ...draft }) => {
      texts.set(draft.key, text)
      return draft
    }),
  )
}
restoreNoteDrafts()

export function typeNoteDraft(key: string, text: string): void {
  texts.set(key, text)
  save()
}

export function openNoteDraft(draft: NoteDraft, text?: string): void {
  if (text !== undefined) texts.set(draft.key, text)
  const { closed: _, ...open } = draft
  const others = noteDrafts.get().filter((d) => d.key !== draft.key && (d.taskId !== draft.taskId || draftTouched(d)))
  noteDrafts.set([...others, open].slice(-MAX_KEPT))
  save()
}

function dropWhere(gone: (draft: NoteDraft) => boolean): void {
  const now = noteDrafts.get()
  const left = now.filter((draft) => !gone(draft))
  if (left.length === now.length) return
  for (const draft of now) if (gone(draft)) texts.delete(draft.key)
  noteDrafts.set(left)
  save()
}

export function leaveNoteDraft(key: string): void {
  const draft = noteDrafts.get().find((d) => d.key === key)
  if (!draft || !draftTouched(draft)) {
    closeNoteDraft(key)
    return
  }
  noteDrafts.set(noteDrafts.get().map((d) => (d === draft ? { ...draft, closed: true } : d)))
  save()
}

export const closeNoteDraft = (key: string): void => dropWhere((draft) => draft.key === key)

export const forgetNoteDrafts = (taskId: string): void => dropWhere((draft) => draft.taskId === taskId)
