import {
  type ChangeDesc,
  ChangeSet,
  type EditorState,
  type Extension,
  StateEffect,
  StateField,
  type Text,
  type Transaction,
} from "@codemirror/state"

interface Layer {
  readonly doc: Text
  readonly crlf: readonly number[]
  readonly edits: ChangeDesc
}

export type Endings = readonly Layer[]

interface Range {
  readonly from: number
  readonly to: number
}

const MOST_LAYERS = 8

const layer = (doc: Text, crlf: readonly number[]): Layer => ({ doc, crlf, edits: ChangeSet.empty(doc.length).desc })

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

function follow(was: Layer, { changes, newDoc }: Transaction, undone: boolean, newest: boolean): Layer {
  if (undone && newDoc.length === was.doc.length && newDoc.eq(was.doc)) return layer(was.doc, was.crlf)
  const edits = was.edits.composeDesc(changes.desc)
  return { ...was, edits: undone || newest ? onlyDifferences(edits, was.doc, newDoc) : edits }
}

function replaced(was: Endings, now: Layer): Endings {
  if (now.crlf.length === 0 && breaksOf(was).length > 0) return [now]
  return [now, ...was.filter(({ crlf, edits }) => crlf.length > 0 && !edits.empty)].slice(0, MOST_LAYERS)
}

const opened = StateField.define<Endings>({
  create: (state) => [layer(state.doc, [])],
  update(was, transaction) {
    const from = transaction.effects.find((effect) => effect.is(setCrlf))
    const undone = transaction.isUserEvent("undo") || transaction.isUserEvent("redo")
    const moved = (all: Endings) =>
      transaction.changes.empty || all.every(({ crlf }) => crlf.length === 0)
        ? all
        : all.map((one, i) => follow(one, transaction, undone, i === 0))
    if (!from) return moved(was)
    const [now, ...older] = replaced(was, layer(transaction.newDoc, from.value))
    return [now as Layer, ...moved(older)]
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

export const keepEndings = (breaks: readonly number[]): Extension => opened.init((state) => [layer(state.doc, breaks)])

export const endingsOf = (state: EditorState): Endings => state.field(opened)

export const resumeEndings = (endings: Endings): Extension => opened.init(() => endings)

export function crlfEverywhere(was: Endings, doc: Text): Endings {
  const breaks: number[] = []
  for (let line = 1; line < doc.lines; line++) breaks.push(doc.line(line).to)
  return replaced(was, layer(doc, breaks))
}

function kept({ crlf, edits }: Layer): number[] {
  const out: number[] = []
  let next = 0
  edits.iterGaps((from, fromNow, length) => {
    while (next < crlf.length && (crlf[next] as number) < from) next++
    for (; next < crlf.length && (crlf[next] as number) < from + length; next++)
      out.push((crlf[next] as number) - from + fromNow)
  })
  return out
}

function newIn({ edits }: Layer, within: readonly Range[]): Range[] {
  const out: Range[] = []
  edits.iterChangedRanges((_from, _to, fromNow, toNow) => {
    for (const range of within) {
      const from = Math.max(fromNow, range.from)
      const to = Math.min(toNow, range.to)
      if (from < to) out.push({ from, to })
    }
  })
  return out
}

function breaksOf([newest, ...older]: Endings): number[] {
  if (!newest) return []
  const out = kept(newest)
  let unsure = older.length > 0 ? newIn(newest, [{ from: 0, to: Number.POSITIVE_INFINITY }]) : []
  for (const one of older) {
    if (unsure.length === 0) break
    for (const at of kept(one)) if (unsure.some(({ from, to }) => from <= at && at < to)) out.push(at)
    unsure = newIn(one, unsure)
  }
  return older.length > 0 ? out.sort((a, b) => a - b) : out
}

export function rawOf(doc: Text, lineBreak: string, endings: Endings): string {
  const text = doc.sliceString(0, doc.length, lineBreak)
  if (lineBreak !== "\n") return text
  const parts: string[] = []
  let done = 0
  for (const at of breaksOf(endings)) {
    parts.push(text.slice(done, at), "\r")
    done = at
  }
  parts.push(text.slice(done))
  return parts.join("")
}

export const rawText = (state: EditorState): string =>
  rawOf(state.doc, state.lineBreak, state.field(opened, false) ?? [])
