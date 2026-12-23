import type { Passage } from "../../editor/passage.ts"
import { t } from "../../i18n/index.ts"
import { keptLists } from "../../lib/kept/kept-lists.ts"
import { getDraft, setDraft } from "../../terminal/composer/term-drafts.ts"
import { replyQuote } from "../../transcript/chat-picker.ts"

export interface NotePlace extends Passage {
  readonly source: string
  readonly above: string | null
  readonly below: string | null
  readonly fate: "same" | "changed" | "gone"
}

export interface DocNote extends NotePlace {
  readonly id: string
  readonly body: string
}

const QUOTE_CHARS = 1500

const isNote = (raw: unknown): raw is DocNote => {
  const note = raw as Partial<DocNote> | null
  return (
    typeof note?.id === "string" &&
    typeof note.body === "string" &&
    typeof note.text === "string" &&
    typeof note.source === "string" &&
    Number.isInteger(note.from) &&
    Number.isInteger(note.to)
  )
}

const kept = keptLists("rove.web.docNotes", isNote)
export const docNotes = kept.store
export const notesOn = kept.of

export const noteFormKey = (key: string): string => `form/doc-note/${key}`

const linesOf = (text: string): string[] => text.split(/\r?\n/)
const filled = (line: string): boolean => line.trim() !== ""

function nextFilled(lines: readonly string[], from: number, step: 1 | -1): string | null {
  for (let i = from; i >= 0 && i < lines.length; i += step) if (filled(lines[i] as string)) return lines[i] as string
  return null
}

function nearest(lines: readonly string[], at: number, wanted: (line: string, i: number) => boolean): number {
  let best = -1
  for (const [i, line] of lines.entries())
    if (wanted(line, i) && (best < 0 || Math.abs(i - at) < Math.abs(best - at))) best = i
  return best
}

const around = (lines: readonly string[], from: number, to: number) => ({
  from,
  to,
  above: nextFilled(lines, from - 2, -1),
  below: nextFilled(lines, to, 1),
})

export function placeOf(doc: string, { from, to, text }: Passage): NotePlace {
  const lines = linesOf(doc)
  return { text, source: lines.slice(from - 1, to).join("\n"), fate: "same", ...around(lines, from, to) }
}

function sameLines(lines: readonly string[], place: NotePlace): number {
  const want = place.source.split("\n")
  let best = -1
  let bestScore = -1
  for (let i = 0; i + want.length <= lines.length; i++) {
    if (!want.every((line, k) => lines[i + k] === line)) continue
    const near = 1 / (2 + Math.abs(i + 1 - place.from))
    const { above, below } = around(lines, i + 1, i + want.length)
    const score = Number(above === place.above) + Number(below === place.below) + near
    if (score > bestScore) {
      best = i
      bestScore = score
    }
  }
  return best
}

export function follow<T extends NotePlace>(place: T, doc: string): T {
  const lines = linesOf(doc)
  const count = place.source.split("\n").length
  const same = sameLines(lines, place)
  if (same >= 0) return { ...place, fate: "same", ...around(lines, same + 1, same + count) }
  const start = place.above === null ? -1 : nearest(lines, place.from - 2, (line) => line === place.above)
  const top = start >= 0 || place.above === null
  const after = nearest(lines, place.to, (line, i) => i > start && line === place.below)
  const bottom = after >= 0 || place.below === null
  const size = place.to - place.from + 1
  let first = top ? start + 1 : after - size
  let last = after >= 0 ? after - 1 : bottom ? lines.length - 1 : start + size
  if (!top && after < 0) {
    const own = place.source.split("\n").filter(filled)
    first = nearest(lines, place.from - 1, (line) => own.includes(line))
    last = first
  }
  first = Math.max(first, 0)
  last = Math.min(last, lines.length - 1)
  while (first <= last && !filled(lines[first] as string)) first++
  while (last >= first && !filled(lines[last] as string)) last--
  if (last < first) return { ...place, fate: "gone" }
  return { ...place, fate: "changed", ...around(lines, first + 1, last + 1) }
}

export function followNotes(key: string, doc: string): void {
  kept.change(key, (notes) => {
    const next = notes.map((note) => follow(note, doc))
    return JSON.stringify(next) === JSON.stringify(notes) ? notes : next
  })
}

export function addNote(key: string, place: NotePlace, body: string): boolean {
  if (!body.trim()) return false
  kept.change(key, (notes) => [...notes, { ...place, id: kept.nextId(), body: body.trim() }])
  return true
}

export function editNote(key: string, id: string, body: string): boolean {
  if (!body.trim()) return false
  kept.change(key, (notes) => notes.map((note) => (note.id === id ? { ...note, body: body.trim() } : note)))
  return true
}

export const dropNotes = (key: string, ids: readonly string[]): void =>
  kept.change(key, (notes) => notes.filter((note) => !ids.includes(note.id)))

export const dropSent = (key: string, sent: readonly DocNote[]): void =>
  kept.change(key, (notes) =>
    notes.filter(({ id, body }) => !sent.some((note) => note.id === id && note.body === body)),
  )

export function moveNotes(from: string, to: string): void {
  const draft = getDraft(noteFormKey(from))
  if (draft && !getDraft(noteFormKey(to))) {
    setDraft(noteFormKey(to), draft)
    setDraft(noteFormKey(from), "")
  }
  let moving: readonly DocNote[] = []
  kept.change(from, (notes) => {
    moving = notes
    return notes.length > 0 ? [] : notes
  })
  if (moving.length > 0) kept.change(to, (notes) => [...notes, ...moving])
}

export function linesLabel({ from, to, fate }: NotePlace): string {
  if (fate === "gone") return t("docNotes.gone")
  return from === to ? t("docNotes.line", { line: from }) : t("docNotes.lines", { from, to })
}

export function notesMessage(path: string, notes: readonly DocNote[]): string {
  const blocks = [...notes]
    .sort((a, b) => a.from - b.from)
    .map((note, i) => {
      const { text, body, fate } = note
      const quoted = replyQuote(text.length > QUOTE_CHARS ? `${text.slice(0, QUOTE_CHARS)}…` : text)
      const since = fate === "changed" ? ` ${t("docNotes.messageChanged")}` : ""
      return `${i + 1}. ${linesLabel(note)}${since}\n${(quoted ?? "").trimEnd()}\n${body}`
    })
  return [t("docNotes.message", { path }), ...blocks].join("\n\n")
}
