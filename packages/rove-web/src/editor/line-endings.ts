import {
  type ChangeDesc,
  ChangeSet,
  type EditorState,
  type Extension,
  StateEffect,
  StateField,
  type Text,
} from "@codemirror/state"

interface Opened {
  readonly doc: Text
  readonly crlf: readonly number[]
  readonly edits: ChangeDesc
}

const openedWith = (doc: Text, crlf: readonly number[]): Opened => ({
  doc,
  crlf,
  edits: ChangeSet.empty(doc.length).desc,
})

function sameEnds(a: string, b: string): readonly [start: number, end: number] {
  const most = Math.min(a.length, b.length)
  let start = 0
  while (start < most && a[start] === b[start]) start++
  let end = 0
  while (end < most - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return [start, end]
}

function onlyDifferences(edits: ChangeDesc, before: Text, now: Text): ChangeDesc {
  let shorter = false
  const left: { from: number; to: number; insert: Text }[] = []
  edits.iterChangedRanges((from, to, fromNow, toNow) => {
    const [start, end] = sameEnds(before.sliceString(from, to), now.sliceString(fromNow, toNow))
    if (start + end > 0) shorter = true
    if (start + end < Math.max(to - from, toNow - fromNow))
      left.push({ from: from + start, to: to - end, insert: now.slice(fromNow + start, toNow - end) })
  })
  return shorter ? ChangeSet.of(left, before.length).desc : edits
}

export const setCrlf = StateEffect.define<readonly number[]>()

const opened = StateField.define<Opened>({
  create: (state) => openedWith(state.doc, []),
  update(was, transaction) {
    const { changes, effects, newDoc } = transaction
    const from = effects.find((effect) => effect.is(setCrlf))
    if (from) return openedWith(newDoc, from.value)
    if (changes.empty || was.crlf.length === 0) return was
    if (transaction.isUserEvent("undo") && newDoc.length === was.doc.length && newDoc.eq(was.doc))
      return openedWith(was.doc, was.crlf)
    return { ...was, edits: onlyDifferences(was.edits.composeDesc(changes.desc), was.doc, newDoc) }
  },
})

export interface MixedText {
  readonly text: string
  readonly crlf: readonly number[]
}

export function splitEndings(raw: string): MixedText {
  const breaks: number[] = []
  const text = raw.replace(/\r\n/g, (_, at: number) => {
    breaks.push(at - breaks.length)
    return "\n"
  })
  return { text, crlf: breaks }
}

export const keepEndings = (breaks: readonly number[]): Extension =>
  opened.init((state) => openedWith(state.doc, breaks))

export function rawText(state: EditorState): string {
  const text = state.sliceDoc()
  const was = state.field(opened, false)
  if (!was || was.crlf.length === 0) return text
  const parts: string[] = []
  let done = 0
  let next = 0
  was.edits.iterGaps((from, fromNow, length) => {
    while (next < was.crlf.length && (was.crlf[next] as number) < from) next++
    for (; next < was.crlf.length && (was.crlf[next] as number) < from + length; next++) {
      const at = (was.crlf[next] as number) - from + fromNow
      parts.push(text.slice(done, at), "\r")
      done = at
    }
  })
  parts.push(text.slice(done))
  return parts.join("")
}
