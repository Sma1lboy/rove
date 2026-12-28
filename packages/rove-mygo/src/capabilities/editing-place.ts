import { prepare } from "../box/flush.ts"
import { ask, geo, textRects } from "../box/geometry.ts"
import { type Box } from "../box/state.ts"
import { domPoint, textPoint } from "../box/text-map.ts"
import { runs } from "../box/text.ts"
import { get } from "../css/cascade.ts"
import { len } from "../css/length.ts"
import { normal } from "../box/text-style.ts"
import { hooks } from "../dom/hooks.ts"

export interface Place {
  node: any
  offset: number
}
export interface Spot {
  id: number
  at: number
  left: number
  top: number
  right: number
  height: number
}

const CHUNK = 64

export const isText = (node: any) => node?.nodeType === 3
export const indexIn = (node: any): number => {
  let i = 0
  for (let p = node.prev; p; p = p.prev) i++
  return i
}
export const childAt = (el: any, i: number): any => {
  let c = el.first
  while (c && i-- > 0) c = c.next
  return c ?? null
}

export const editableAttribute = (el: any): string | null => {
  const said = el.at?.get("contenteditable")
  return said === undefined ? null : said === "" ? "true" : said
}

export function isEditable(node: any): boolean {
  for (let el = node?.nodeType === 1 ? node : node?.parentElement; el; el = el.parentElement) {
    const said = editableAttribute(el)
    if (said && said !== "inherit") return said !== "false"
  }
  return false
}

export function hostOf(node: any): any {
  if (!isEditable(node)) return null
  let el = node.nodeType === 1 ? node : node.parentElement
  while (el.parentElement && isEditable(el.parentElement)) el = el.parentElement
  return el
}

export const isBlock = (el: any): boolean => /^(?!inline|contents|none)./.test(hooks.computed(el).display ?? "")

export function blockOf(node: any): any {
  let el = node.nodeType === 1 ? node : node.parentElement
  while (el?.parentElement && !isBlock(el)) el = el.parentElement
  return el
}

export function nearText({ node, offset }: Place): Place {
  if (isText(node)) return { node, offset }
  const before = childAt(node, offset - 1)
  if (offset > 0 && isText(before)) return { node: before, offset: before.str.length }
  const after = childAt(node, offset)
  if (isText(after)) return { node: after, offset: 0 }
  return { node, offset }
}

export const boxesOf = (el: any): Box[] => [
  ...(el.bx?.items ? [el.bx] : []),
  ...(el.anon ?? []).filter((b: Box) => b.items),
]

function edges(el: any) {
  const side = (name: string) => len(get(el.C, `padding-${name}`), el.C.inh.fs)?.p ?? 0
  return { left: side("left"), top: side("top"), right: side("right") }
}

const NONE = { left: 0, top: 0, right: 0 }

function lineHeight(el: any): number {
  const { v, fs } = el.C.inh
  const said = v["line-height"]
  return said === "normal" ? normal(fs, v["font-family"]) : said.endsWith("px") ? Number.parseFloat(said) : +said * fs
}

export const drawnLength = (box: Box): number =>
  runs(box.items!, box.el.C).items.reduce((n, r) => n + (r.length === 1 ? 1 : r[0].length), 0)

export function spotOf(place: Place): Spot | null {
  const { node, offset } = nearText(place)
  const el = isText(node) ? node.parentElement : node
  if (!el?.C) return null
  const inBox = (box: Box, at: number): Spot => ({
    id: box.id,
    at,
    ...(box === box.el.bx ? edges(box.el) : NONE),
    height: lineHeight(box.el),
  })
  if (isText(node)) {
    const point = textPoint(node, offset)
    if (!point) return null
    for (let up = el; up; up = up.parentElement)
      for (const box of boxesOf(up)) if (box.id === point.id) return inBox(box, point.at)
    return null
  }
  for (let up = el; up && isEditable(up); up = up.parentElement) {
    const boxes = boxesOf(up)
    const box = offset > 0 ? boxes.at(-1) : boxes[0]
    if (box) {
      const all = offset > 0 && childAt(node, offset - 1)?.localName !== "br" ? drawnLength(box) : 0
      return inBox(box, all)
    }
    if (up.bx) return { id: up.bx.id, at: 0, ...edges(up), height: lineHeight(up) }
  }
  return null
}

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

const rectsOf = (flat: number[] | null): Rect[] => {
  const all: Rect[] = []
  for (let i = 0; flat && i < flat.length; i += 4)
    all.push({
      left: flat[i]!,
      top: flat[i + 1]!,
      right: flat[i]! + flat[i + 2]!,
      bottom: flat[i + 1]! + flat[i + 3]!,
    })
  return all
}

const partsOf = (id: number, from: number, to: number, step: number) => {
  const parts: { id: number; from: number; to: number }[] = []
  for (let i = from; i < to; i += step) parts.push({ id, from: i, to: Math.min(i + step, to) })
  return parts
}

const away = (at: number, from: number, to: number) => Math.max(from - at, at - to, 0)

export function caretRect(place: Place): Rect | null {
  const spot = spotOf(place)
  if (!spot) return null
  if (geo.size || spot) ask([spot.id])
  const box = geo.get(spot.id)
  const parts = [
    { id: spot.id, from: spot.at, to: spot.at + 1 },
    { id: spot.id, from: Math.max(0, spot.at - 1), to: spot.at },
  ].filter((p) => p.to > p.from)
  const answers = textRects(parts)
  const next = rectsOf(answers[0] ?? null)[0]
  if (next) return { ...next, right: next.left }
  const last = spot.at > 0 ? rectsOf(answers.at(-1) ?? null).at(-1) : undefined
  if (last) return { ...last, left: last.right }
  if (!box) return null
  const left = box[0]! + spot.left
  const top = box[1]! + spot.top
  return { left, right: left, top, bottom: top + spot.height }
}

export function placeInBox(box: Box, x: number, y: number): Place {
  const n = drawnLength(box)
  const nothing = { node: box.el, offset: 0 }
  if (!n) return nothing
  const chunks = n > CHUNK * 4 ? partsOf(box.id, 0, n, CHUNK) : [{ id: box.id, from: 0, to: n }]
  let chars: { at: number; to: number; rect: Rect }[] = []
  const measure = (parts: { id: number; from: number; to: number }[]) =>
    textRects(parts).flatMap((flat, i) => rectsOf(flat).map((rect) => ({ at: parts[i]!.from, to: parts[i]!.to, rect })))
  const rough = chunks.length > 1 ? measure(chunks) : []
  if (rough.length) {
    const near = Math.min(...rough.map((c) => away(y, c.rect.top, c.rect.bottom)))
    const wanted = new Set(rough.filter((c) => away(y, c.rect.top, c.rect.bottom) <= near + 1).map((c) => c.at))
    chars = measure([...wanted].flatMap((from) => partsOf(box.id, from, Math.min(from + CHUNK, n), 1)))
  } else chars = measure(partsOf(box.id, 0, n, 1))
  if (!chars.length) return domPoint({ id: box.id, at: 0 }) ?? nothing
  const near = Math.min(...chars.map((c) => away(y, c.rect.top, c.rect.bottom)))
  let best = chars[0]!
  let gap = Number.POSITIVE_INFINITY
  for (const c of chars) {
    if (away(y, c.rect.top, c.rect.bottom) > near) continue
    const d = away(x, c.rect.left, c.rect.right)
    if (d < gap) [best, gap] = [c, d]
  }
  const past = x > (best.rect.left + best.rect.right) / 2
  const breaks = best.rect.right - best.rect.left < 0.5 && best.to === n
  return domPoint({ id: box.id, at: past && !breaks ? best.to : best.at }) ?? nothing
}

interface Part {
  id: number
  box?: Box
  el?: any
}

function partsIn(el: any): Part[] {
  const own = boxesOf(el).map((box) => ({ id: box.id, box }))
  if (el.bx?.items) return own
  const out: Part[] = [...own]
  const walk = (parent: any) => {
    for (let c = parent.firstElementChild; c; c = c.nextElementSibling) {
      if (!c.C || c.C.display === "none") continue
      if (c.bx) {
        if (!/^inline/.test(c.C.display)) out.push({ id: c.bx.id, el: c })
      } else walk(c)
    }
  }
  walk(el)
  return out
}

export function placeFromPoint(top: any, x: number, y: number): Place | null {
  prepare()
  for (let el = top; el; ) {
    const parts = partsIn(el)
    if (!parts.length) return { node: el, offset: 0 }
    ask(parts.map((p) => p.id))
    let best: Part | null = null
    let far = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY]
    for (const part of parts) {
      const [px, py, w, h] = geo.get(part.id) ?? [0, 0, 0, 0]
      if (!w && !h) continue
      const d = [away(y, py!, py! + h!), away(x, px!, px! + w!)]
      if (d[0]! < far[0]! || (d[0] === far[0] && d[1]! < far[1]!)) [best, far] = [part, d]
    }
    if (!best) return { node: el, offset: 0 }
    if (best.box) return placeInBox(best.box, x, y)
    if (isEditable(top) && !isEditable(best.el)) {
      const [bx, , w] = geo.get(best.id)!
      return { node: best.el.parentNode, offset: indexIn(best.el) + (x > bx! + w! / 2 ? 1 : 0) }
    }
    el = best.el
  }
  return null
}

export function elementFromPoint(top: any, x: number, y: number): any {
  prepare()
  let found: any = null
  for (let el = top; el; ) {
    const kids: any[] = []
    for (let c = el.lastElementChild; c; c = c.previousElementSibling)
      if (c.C && c.C.display !== "none" && c.C.inh.v["pointer-events"] !== "none") kids.push(c)
    const drawn = kids.filter((c) => c.bx)
    if (drawn.length) ask(drawn.map((c) => c.bx.id))
    const inside = (c: any) => {
      const [cx, cy, w, h] = c.bx ? geo.get(c.bx.id)! : [0, 0, 0, 0]
      return x >= cx! && y >= cy! && x < cx! + w! && y < cy! + h!
    }
    const next = drawn.find(inside) ?? null
    if (next) found = next
    el = next
  }
  return found
}
