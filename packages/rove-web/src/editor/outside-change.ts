import { type EditorState, Text, Transaction, type TransactionSpec } from "@codemirror/state"
import { diffArrays } from "diff"
import { rawText, setCrlf, splitEndings } from "./line-endings.ts"

export interface Span {
  readonly from: number
  readonly to: number
  readonly insert: string
}

const GIVE_UP_MS = 200

export function changedSpan(before: string, after: string): Span {
  const most = Math.min(before.length, after.length)
  let from = 0
  while (from < most && before[from] === after[from]) from++
  let tail = 0
  while (tail < most - from && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
  return { from, to: before.length - tail, insert: after.slice(from, after.length - tail) }
}

const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? []

function wholeLines(before: string, after: string): Span {
  const { from, to } = changedSpan(before, after)
  const start = from === 0 ? 0 : before.lastIndexOf("\n", from - 1) + 1
  const next = before.indexOf("\n", to)
  const end = next < 0 ? before.length : next
  return { from: start, to: end, insert: after.slice(start, after.length - (before.length - end)) }
}

export function outsideChanges(before: string, after: string): Span[] {
  const parts = diffArrays(linesOf(before), linesOf(after), { timeout: GIVE_UP_MS })
  if (!parts) return [wholeLines(before, after)]
  const out: Span[] = []
  let at = 0
  let gap: { from: number; old: string; next: string } | null = null
  const close = () => {
    if (!gap) return
    const { from, old, next } = gap
    const kept = next.startsWith(`${old}\n`) ? old.length : 0
    out.push({ from: from + kept, to: from + old.length, insert: next.slice(kept) })
    gap = null
  }
  for (const { value, added, removed } of parts) {
    const text = value.join("")
    if (!added && !removed) {
      close()
      at += text.length
      continue
    }
    gap ??= { from: at, old: "", next: "" }
    if (added) gap.next += text
    else {
      gap.old += text
      at += text.length
    }
  }
  close()
  return out
}

const asChange = ({ from, to, insert }: Span) => ({ from, to, insert: Text.of(insert.split("\n")) })

export function outsideEdit(state: EditorState, raw: string): TransactionSpec | null {
  if (rawText(state) === raw) return null
  const { text, crlf } = splitEndings(raw)
  const before = state.doc.toString()
  const spans = outsideChanges(before, text)
  const close = spans.map(({ from, to, insert }) => {
    const span = changedSpan(before.slice(from, to), insert)
    return asChange({ ...span, from: from + span.from, to: from + span.to })
  })
  return {
    changes: spans.map(asChange),
    selection: state.selection.map(state.changes(close)),
    effects: setCrlf.of(crlf),
    annotations: Transaction.addToHistory.of(false),
  }
}
