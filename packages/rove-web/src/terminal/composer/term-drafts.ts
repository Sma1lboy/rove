import { createStore } from "../../store.ts"

const KEPT = "rove.web.drafts"
export const NEW_SESSION_DRAFT = "form/new-session"
export const REVIEW_NOTES_DRAFT = "form/review-notes"
const MOVED = [
  ["rove.web.newSession.prompt", NEW_SESSION_DRAFT],
  ["rove.web.noteDrafts", REVIEW_NOTES_DRAFT],
] as const
const drafts = new Map<string, string>()
const listeners = new Set<() => void>()

export function restoreDrafts(): void {
  drafts.clear()
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(KEPT) ?? "{}")
    if (!raw || typeof raw !== "object") return
    for (const [key, text] of Object.entries(raw)) if (typeof text === "string" && text !== "") drafts.set(key, text)
    for (const [old, key] of MOVED) {
      const text = sessionStorage.getItem(old)
      if (text && !drafts.has(key)) setDraft(key, text)
      sessionStorage.removeItem(old)
    }
  } catch {}
}

export const draftKey = (taskId: string, tabId: string): string => `${taskId}/${tabId}`

export const getDraft = (key: string): string => drafts.get(key) ?? ""

const sending = createStore<Readonly<Record<string, { readonly by: number; readonly text: string } | undefined>>>({})
export const draftHeld = (key: string): boolean => sending.get()[key] !== undefined
export const onDraftHeld = (listener: () => void): (() => void) => sending.subscribe(listener)

const unsaid = (key: string, now: string): string => {
  const held = sending.get()[key]
  return held ? leftAfterSend(now, held.text) : now
}

function save(): void {
  try {
    sessionStorage.setItem(
      KEPT,
      JSON.stringify(
        Object.fromEntries(
          [...drafts].flatMap(([key, text]) => {
            const rest = unsaid(key, text)
            return rest ? [[key, rest]] : []
          }),
        ),
      ),
    )
  } catch {}
}

export function holdDraft(key: string): () => void {
  const step = (by: number) => {
    const held = sending.get()[key]
    const now = (held?.by ?? 0) + by
    sending.set({ ...sending.get(), [key]: now > 0 ? { by: now, text: held?.text ?? getDraft(key) } : undefined })
    save()
  }
  step(1)
  return () => step(-1)
}

export function setDraft(key: string, text: string): void {
  if (text === "") drafts.delete(key)
  else drafts.set(key, text)
  save()
  for (const listener of listeners) listener()
}

export const leftAfterSend = (now: string, sent: string): string =>
  now.startsWith(sent) ? now.slice(sent.length) : now

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
restoreDrafts()

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u
const OPEN_PUNCT = /[([{«“‘]$/
const CLOSE_PUNCT = /^[,.;:!?)\]}»”’]/

export function insertSpacing(before: string, spoken: string): boolean {
  if (before === "" || spoken === "") return false
  if (/\s$/.test(before) || /^\s/.test(spoken)) return false
  const prev = Array.from(before).at(-1) ?? ""
  const next = Array.from(spoken)[0] ?? ""
  if (CJK.test(prev) || CJK.test(next)) return false
  if (OPEN_PUNCT.test(prev) || CLOSE_PUNCT.test(next)) return false
  return true
}

export function insertAt(
  current: string,
  spoken: string,
  start: number,
  end: number,
): { readonly next: string; readonly start: number; readonly end: number; readonly caret: number } {
  const from = Math.max(0, Math.min(start, current.length))
  const to = Math.max(from, Math.min(end, current.length))
  const before = current.slice(0, from)
  const after = current.slice(to)
  const head = insertSpacing(before, spoken) ? " " : ""
  const tail = insertSpacing(spoken, after) ? " " : ""
  const spanStart = from + head.length
  const spanEnd = spanStart + spoken.length
  return {
    next: `${before}${head}${spoken}${tail}${after}`,
    start: spanStart,
    end: spanEnd,
    caret: spanEnd,
  }
}

export function insertDraft(
  key: string,
  spoken: string,
  start?: number,
  end?: number,
): {
  readonly before: string
  readonly next: string
  readonly at: number
  readonly end: number
  readonly span: readonly [number, number]
  readonly caret: number
} {
  const before = getDraft(key)
  const at = start ?? before.length
  const stop = end ?? at
  const edit = insertAt(before, spoken, at, stop)
  setDraft(key, edit.next)
  return { before, next: edit.next, at, end: stop, span: [edit.start, edit.end], caret: edit.caret }
}

export function appendQuote(key: string, quote: string): void {
  const typed = getDraft(key).trimEnd()
  setDraft(key, typed === "" ? quote : `${typed}\n\n${quote}`)
}

export const composerFor = (key: string) =>
  document.querySelector<HTMLFormElement>(`[data-composer="${CSS.escape(key)}"]`)

export function appendAndFocus(key: string, text: string): void {
  appendQuote(key, text)
  const field = composerFor(key)?.querySelector("textarea")
  const openIosKeyboardWithinTap = () => field?.focus()
  openIosKeyboardWithinTap()
  requestAnimationFrame(() => {
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
  })
}
