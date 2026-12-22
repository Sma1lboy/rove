import { type RefObject, useEffect, useRef } from "react"
import { createStore, useStore } from "../../store.ts"

const DOUBLE_PRESS_MS = 1000
const NOT_KNOWN = "?"
const KEPT = "rove.web.drafts.asks"
const writtenUnder = new Map<string, string>()
const toldAt = createStore<Readonly<Record<string, number>>>({})

export function restoreWrittenUnder(): void {
  writtenUnder.clear()
  try {
    for (const [key, ask] of Object.entries(JSON.parse(sessionStorage.getItem(KEPT) ?? "{}")))
      if (typeof ask === "string") writtenUnder.set(key, ask)
  } catch {}
}
restoreWrittenUnder()

export function wroteUnder(key: string, ask: string | null): void {
  if (ask === null) writtenUnder.delete(key)
  else writtenUnder.set(key, ask)
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(Object.fromEntries(writtenUnder)))
  } catch {}
}

export function tellQuestionMoved(key: string): void {
  toldAt.set({ ...toldAt.get(), [key]: performance.now() })
}

function clearTold(key: string): void {
  if (!(key in toldAt.get())) return
  const { [key]: _told, ...rest } = toldAt.get()
  toldAt.set(rest)
}

export function wholeSelected(field: HTMLTextAreaElement | null): boolean {
  return (
    field !== null &&
    field.value.trim() !== "" &&
    field.selectionStart === 0 &&
    field.selectionEnd === field.value.length
  )
}

function useReplacedDraft(
  key: string,
  text: string,
  question: string | undefined,
  field: RefObject<HTMLTextAreaElement | null>,
): void {
  const replaced = useRef<{ readonly key: string; readonly text: string; readonly under: string } | null>(null)
  useEffect(() => {
    const el = field.current
    if (!el || question === undefined) return
    const starts = (e: Event) => {
      const kind = e instanceof InputEvent ? e.inputType : ""
      if (kind === "insertCompositionText" || (e instanceof InputEvent && !kind.startsWith("insert"))) return
      if (e.type === "paste" && !(e as ClipboardEvent).clipboardData?.getData("text")) return
      const under = writtenUnder.get(key)
      if (under === undefined || under === question || !wholeSelected(el)) return
      replaced.current = { key, text: el.value, under }
      wroteUnder(key, question)
    }
    const events = ["beforeinput", "compositionstart", "paste"]
    for (const name of events) el.addEventListener(name, starts, true)
    return () => {
      for (const name of events) el.removeEventListener(name, starts, true)
    }
  }, [key, question, field])
  const last = useRef(text)
  useEffect(() => {
    const was = replaced.current
    if (last.current !== text && was?.key === key && was.text === text) {
      wroteUnder(key, was.under)
      replaced.current = null
    }
    last.current = text
  }, [key, text])
}

export function useQuestionHold(
  key: string,
  text: string,
  empty: boolean,
  question: string | undefined,
  field: RefObject<HTMLTextAreaElement | null>,
) {
  useReplacedDraft(key, text, question, field)
  useEffect(() => {
    const under = writtenUnder.get(key)
    if (empty) {
      if (under !== undefined) wroteUnder(key, null)
      clearTold(key)
    } else if (under === undefined || (under === NOT_KNOWN && question === "")) wroteUnder(key, question ?? NOT_KNOWN)
  }, [key, empty, question])
  return {
    moved: useStore(toldAt)[key] !== undefined,
    holds: (): boolean => {
      const under = writtenUnder.get(key)
      if (question !== undefined && under !== undefined && under !== question) {
        wroteUnder(key, question)
        tellQuestionMoved(key)
        return true
      }
      const told = toldAt.get()[key]
      if (told !== undefined && performance.now() - told < DOUBLE_PRESS_MS) {
        tellQuestionMoved(key)
        return true
      }
      clearTold(key)
      return false
    },
  }
}
