import { historyField, redoDepth, undoDepth } from "@codemirror/commands"
import { EditorState, type Extension, Text } from "@codemirror/state"
import {
  type Endings,
  crlfEverywhere,
  endingsOf,
  keepEndings,
  rawOf,
  resumeEndings,
  splitEndings,
} from "./line-endings.ts"
import { outsideEdit } from "./outside-change.ts"

interface Kept {
  readonly size: number
  readonly doc: Text
  readonly ending: string
  readonly endings: Endings
  readonly past: Extension
}

const MOST_FILES = 20
const MOST_TEXT = 20_000_000
const kept = new Map<string, Kept>()

export function keepUndo(slot: string, state: EditorState): void {
  kept.delete(slot)
  if (undoDepth(state) + redoDepth(state) === 0) return
  const endings = endingsOf(state)
  const size = Math.max(state.doc.length, ...endings.map(({ doc }) => doc.length))
  if (size > MOST_TEXT) return
  const past = state.field(historyField)
  kept.set(slot, {
    doc: state.doc,
    ending: state.lineBreak,
    endings,
    size,
    past: historyField.init(() => past),
  })
  let total = 0
  for (const one of kept.values()) total += one.size
  for (const [oldest, one] of kept) {
    if (kept.size <= MOST_FILES && total <= MOST_TEXT) break
    kept.delete(oldest)
    total -= one.size
  }
}

export function endingFor(slot: string, raw: string): string {
  const before = kept.get(slot)
  if (before && rawOf(before.doc, before.ending, before.endings) === raw) return before.ending
  return /\r\n/.test(raw) && !/(?:^|[^\r])\n/.test(raw) ? "\r\n" : "\n"
}

function startFrom(slot: string | null, raw: string, ending: string): { doc: Text; extensions: Extension } {
  const before = slot === null ? undefined : kept.get(slot)
  if (!before) {
    const { text, crlf } = splitEndings(raw)
    return { doc: Text.of(text.split("\n")), extensions: keepEndings(crlf) }
  }
  const { doc, past } = before
  const mixed = before.ending !== "\n" && ending === "\n"
  const endings = mixed ? crlfEverywhere(before.endings, doc) : before.endings
  return { doc, extensions: [past, resumeEndings(endings)] }
}

export function startState(slot: string | null, raw: string, ending: string, extensions: Extension): EditorState {
  const start = startFrom(slot, raw, ending)
  const state = EditorState.create({
    doc: start.doc,
    extensions: [start.extensions, EditorState.lineSeparator.of(ending), extensions],
  })
  const change = outsideEdit(state, raw)
  return change ? state.update(change).state : state
}
