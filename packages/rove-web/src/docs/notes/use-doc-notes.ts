import { type RefObject, useCallback, useEffect, useMemo, useState } from "react"
import { flushSync } from "react-dom"
import type { Passage } from "../../editor/passage.ts"
import type { TextDoc } from "../../editor/text-doc.ts"
import { useStore } from "../../store.ts"
import { patchDraft, useFormDraft } from "../../terminal/composer/form-draft.ts"
import { type NotePlace, addNote, docNotes, editNote, follow, followNotes, noteFormKey, placeOf } from "./doc-notes.ts"

export interface NoteForm {
  readonly body: string
  readonly place: NotePlace | null
  readonly editing: string
}

const BLANK: NoteForm = { body: "", place: null, editing: "" }
const FOLLOW_MS = 300

export const useNoteForm = (docKey: string) => useFormDraft<NoteForm>(noteFormKey(docKey), BLANK)

export function saveNote(docKey: string, { body, place, editing }: NoteForm, text: string): boolean {
  if (editing) return editNote(docKey, editing, body)
  return place !== null && addNote(docKey, follow(place, text), body)
}

export function useDocNotes(doc: TextDoc, root: RefObject<HTMLElement | null>) {
  const docKey = doc.source.key
  const { phase, disk, text } = useStore(doc.state)
  const { now, clear, patch } = useNoteForm(docKey)
  const { place } = now
  const notes = useStore(docNotes)[docKey]
  const [followed, setFollowed] = useState(text)
  const [goTo, setGoTo] = useState<NotePlace | null>(null)
  const readable = phase === "ready" && disk !== null && !disk.readOnly
  useEffect(() => {
    if (!readable) return
    const timer = setTimeout(() => {
      followNotes(docKey, text)
      setFollowed(text)
      const moved = place && follow(place, text)
      if (moved && JSON.stringify(moved) !== JSON.stringify(place))
        patchDraft(noteFormKey(docKey), BLANK, { place: moved })
    }, FOLLOW_MS)
    return () => clearTimeout(timer)
  }, [docKey, text, readable, place])
  // biome-ignore lint/correctness/useExhaustiveDependencies: an editor drops marks inside text it replaced, so new text marks again
  const marks = useMemo(
    () => [...(notes ?? []), ...(place ? [place] : [])].filter(({ fate }) => fate !== "gone"),
    [notes, place, followed],
  )
  const show = useCallback((to: NotePlace | null) => setGoTo(to && { ...to }), [])
  const annotate = (passage: Passage) => {
    const { text } = doc.state.get()
    saveNote(docKey, now, text)
    flushSync(() => {
      clear()
      patch({ place: placeOf(text, passage) })
    })
    root.current?.querySelector<HTMLElement>("[data-doc-note-form] textarea")?.focus()
  }
  return { marks, goTo, show, annotate }
}
