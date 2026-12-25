import type { EditorView } from "@tiptap/pm/view"
import { type Spot, isItem } from "./move.ts"

export interface Unit {
  readonly pos: number
  readonly el: HTMLElement
}

export interface Landing extends Spot {
  readonly left: number
  readonly width: number
  readonly y: number
}

const INDENT = 24
const SEEK = [0, -8, 8, -16, 16, -28, 28]

const topAt = (view: EditorView, el: Element): number => {
  const at = [...view.dom.children].indexOf(el)
  let pos = 0
  for (let i = 0; i < Math.min(at, view.state.doc.childCount); i++) pos += view.state.doc.child(i).nodeSize
  return pos
}

function itemAt(view: EditorView, el: HTMLElement): number | null {
  const $at = view.state.doc.resolve(view.posAtDOM(el, 0))
  for (let depth = $at.depth; depth > 0; depth--)
    if (isItem($at.node(depth)) && view.nodeDOM($at.before(depth)) === el) return $at.before(depth)
  return null
}

function hitAt(view: EditorView, y: number): Element | null {
  const { dom } = view
  const box = dom.getBoundingClientRect()
  for (const near of SEEK) {
    const all = dom.ownerDocument.elementsFromPoint(box.right - 2, y + near)
    const hit = all.find((el) => el !== dom && dom.contains(el))
    if (hit) return hit
  }
  return null
}

function topOf(view: EditorView, hit: Element): HTMLElement {
  let el = hit
  while (el.parentElement && el.parentElement !== view.dom) el = el.parentElement
  return el as HTMLElement
}

export function unitAt(view: EditorView, y: number): Unit | null {
  const hit = hitAt(view, y)
  if (!hit) return null
  const li = hit.closest<HTMLElement>("li")
  const item = li && view.dom.contains(li) ? itemAt(view, li) : null
  if (li && item !== null) return { pos: item, el: li }
  const el = topOf(view, hit)
  return { pos: topAt(view, el), el }
}

export function firstLine(el: HTMLElement): { left: number; middle: number } {
  const text = el.matches("li") ? (el.querySelector<HTMLElement>("p,h1,h2,h3,h4,h5,h6,pre") ?? el) : el
  const box = text.getBoundingClientRect()
  const line = Number.parseFloat(getComputedStyle(text).lineHeight) || 22
  return { left: el.getBoundingClientRect().left, middle: box.top + Math.min(line, box.height) / 2 }
}

export function landingAt(view: EditorView, x: number, y: number, from: number): Landing | null {
  const { doc } = view.state
  const item = isItem(doc.nodeAt(from))
  const hit = hitAt(view, y)
  if (!hit) return null
  const top = topOf(view, hit)
  const at = topAt(view, top)
  let li = item ? hit.closest<HTMLElement>("li") : null
  if (li && !view.dom.contains(li)) li = null
  if (!li) {
    const box = top.getBoundingClientRect()
    const under = y > box.top + box.height / 2
    const size = doc.nodeAt(at)?.nodeSize ?? 0
    return { pos: under ? at + size : at, left: box.left, width: box.width, y: under ? box.bottom + 4 : box.top - 4 }
  }
  const own = itemAt(view, li)
  if (own === null) return null
  const row = firstLine(li)
  const box = li.getBoundingClientRect()
  const list = li.querySelector<HTMLElement>(":scope > div > :is(ul, ol)")
  const text = list ? list.getBoundingClientRect().top : box.bottom
  if (y < (box.top + text) / 2 && y < row.middle + 40)
    return { pos: own, left: box.left, width: box.width, y: box.top - 4 }
  if (list) {
    const first = list.firstElementChild as HTMLElement
    const inner = itemAt(view, first)
    const { left, width, top: edge } = first.getBoundingClientRect()
    return inner === null ? null : { pos: inner, left, width, y: edge - 4 }
  }
  if (x > box.left + INDENT * 2 && x < box.left + INDENT * 5 && own !== from)
    return { pos: own, nest: true, left: box.left + INDENT, width: box.width - INDENT, y: box.bottom + 4 }
  let [last, pos] = [li, own]
  while (x < last.getBoundingClientRect().left - INDENT / 2 && !last.nextElementSibling) {
    const up = last.parentElement?.closest<HTMLElement>("li")
    const outer = up && view.dom.contains(up) ? itemAt(view, up) : null
    if (!up || outer === null) break
    ;[last, pos] = [up, outer]
  }
  const { left, width } = last.getBoundingClientRect()
  return { pos: pos + (doc.nodeAt(pos)?.nodeSize ?? 0), left, width, y: box.bottom + 4 }
}
