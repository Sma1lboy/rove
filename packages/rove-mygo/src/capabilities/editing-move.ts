import { type Place, blockOf, boxesOf, caretRect, childAt, isBlock, isEditable, isText, nearText, placeFromPoint, placeInBox } from "./editing-place.ts"

export type Unit = "character" | "word" | "line" | "lineboundary" | "documentboundary" | "paragraph"

interface Piece {
  node: any
  from: number
}
interface Line {
  text: string
  pieces: Piece[]
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const words = new Intl.Segmenter(undefined, { granularity: "word" })
const BREAK = "\n"

export function lineOf(block: any): Line {
  const line: Line = { text: "", pieces: [] }
  const walk = (el: any) => {
    for (let c = el.first; c; c = c.next) {
      if (isText(c)) {
        line.pieces.push({ node: c, from: line.text.length })
        line.text += c.str
      } else if (c.nodeType === 1 && c.localName === "br") line.text += BREAK
      else if (c.nodeType === 1 && isEditable(c) && !isBlock(c)) walk(c)
    }
  }
  walk(block)
  return line
}

const indexOf = (line: Line, { node, offset }: Place): number => {
  const piece = line.pieces.find((p) => p.node === node)
  return piece ? piece.from + offset : 0
}

function placeAt(block: any, line: Line, at: number): Place {
  const piece = line.pieces.findLast((p) => p.from <= at && p.node.str.length > 0) ?? line.pieces[0]
  if (!piece) return { node: block, offset: 0 }
  const next = line.pieces.find((p) => p.from >= at && p.node.str.length > 0)
  if (at > piece.from + piece.node.str.length && next) return { node: next.node, offset: 0 }
  return { node: piece.node, offset: Math.min(at - piece.from, piece.node.str.length) }
}

const holdsText = (el: any): boolean => {
  if (!isBlock(el) || !isEditable(el)) return false
  for (let c = el.first; c; c = c.next) {
    if (isText(c) ? c.str : c.nodeType === 1 && !isBlock(c)) return true
  }
  return !el.first
}

function blocksOf(host: any): any[] {
  const all: any[] = []
  const walk = (el: any) => {
    if (holdsText(el)) return void all.push(el)
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (isEditable(c)) walk(c)
  }
  walk(host)
  return all
}

function beside(host: any, block: any, step: 1 | -1): any {
  const all = blocksOf(host)
  return all[all.indexOf(block) + step] ?? null
}

const edge = (block: any, end: boolean): Place => {
  const line = lineOf(block)
  return placeAt(block, line, end ? line.text.replace(/\n$/, "").length : 0)
}

const segment = (kind: Intl.Segmenter, text: string) => [...kind.segment(text)]

function stepIn(text: string, at: number, step: 1 | -1, word: boolean): number | null {
  if (step > 0 ? at >= text.replace(/\n$/, "").length : at <= 0) return null
  const parts = segment(word ? words : graphemes, text)
  if (!word) {
    if (step > 0) return parts.find((p) => p.index + p.segment.length > at)!.index + parts.find((p) => p.index + p.segment.length > at)!.segment.length
    return parts.findLast((p) => p.index < at)!.index
  }
  if (step > 0) {
    const next = parts.find((p) => p.isWordLike && p.index + p.segment.length > at)
    return next ? next.index + next.segment.length : text.length
  }
  return parts.findLast((p) => p.isWordLike && p.index < at)?.index ?? 0
}

export function wordAt(place: Place): [Place, Place] {
  const block = blockOf(place.node)
  const line = lineOf(block)
  const at = indexOf(line, nearText(place))
  const parts = segment(words, line.text)
  const word = parts.find((p) => p.index + p.segment.length > at) ?? parts.at(-1)
  if (!word) return [place, place]
  return [placeAt(block, line, word.index), placeAt(block, line, word.index + word.segment.length)]
}

export const paragraphAt = (place: Place): [Place, Place] => {
  const block = blockOf(place.node)
  return [edge(block, false), edge(block, true)]
}

function boxAround(place: Place) {
  const { node } = nearText(place)
  for (let el = isText(node) ? node.parentElement : node; el; el = el.parentElement) {
    const boxes = boxesOf(el)
    if (!boxes.length) continue
    const holds = (item: any) => item === node || item.contains?.(node)
    return boxes.find((b) => b.items!.some(holds)) ?? boxes[0]!
  }
  return null
}

let column: number | null = null
export const forgetColumn = () => {
  column = null
}

function vertical(host: any, place: Place, step: 1 | -1): Place | null {
  const from = caretRect(place)
  if (!from) return null
  column ??= from.left
  const height = Math.max(8, from.bottom - from.top)
  const { top, bottom } = host.getBoundingClientRect()
  for (let y = step > 0 ? from.bottom + 2 : from.top - 2; y > top - height && y < bottom + height; y += (step * height) / 2) {
    const there = placeFromPoint(host, column, y)
    const rect = there && caretRect(there)
    if (rect && (step > 0 ? rect.top > from.top + height / 2 : rect.bottom < from.bottom - height / 2)) return there
  }
  return null
}

export function moved(host: any, from: Place, step: 1 | -1, unit: Unit): Place {
  const place = nearText(from)
  const block = blockOf(place.node)
  if (unit !== "line") forgetColumn()
  if (unit === "documentboundary") {
    const all = blocksOf(host)
    const last = step > 0 ? all.at(-1) : all[0]
    return last ? edge(last, step > 0) : place
  }
  if (unit === "paragraph") return edge(block, step > 0)
  if (unit === "line") return vertical(host, place, step) ?? moved(host, place, step, "documentboundary")
  if (unit === "lineboundary") {
    const rect = caretRect(place)
    const box = boxAround(place)
    return rect && box ? placeInBox(box, step > 0 ? 1e6 : -1e6, (rect.top + rect.bottom) / 2) : place
  }
  const line = lineOf(block)
  const at = stepIn(line.text, indexOf(line, place), step, unit === "word")
  if (at !== null) return placeAt(block, line, at)
  const next = beside(host, block, step)
  if (!next) return place
  const start = edge(next, step < 0)
  return unit === "word" ? moved(host, start, step, unit) : start
}

export const childBefore = (place: Place) => (isText(place.node) ? null : childAt(place.node, place.offset - 1))
