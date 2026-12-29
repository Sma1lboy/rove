import type { selectorOf } from "../browser-pick-page.ts"

export type Point = readonly [x: number, y: number]

export interface Spot {
  readonly at: string
  readonly dx: number
  readonly dy: number
  readonly node: HTMLElement | SVGElement
  readonly shape: Element
  x: number
  y: number
  el: Element | null
  boxes: readonly Element[]
  shot?: "reach" | "out"
  onView?: Point
  onPage?: Point
}

export function placesIn(win: Window, select: typeof selectorOf) {
  const doc = win.document
  const html = doc.documentElement
  const root = () => doc.scrollingElement ?? html
  const styleOf = (el: Element) => win.getComputedStyle(el)
  const clips = (el: Element) => {
    if (el === root() || el === html) return false
    if (el === doc.body && styleOf(html).overflowY === "visible") return false
    return (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) && styleOf(el).overflowY !== "visible"
  }
  const boxesOf = (el: Element | null): Element[] => {
    const boxes: Element[] = []
    for (let up = el; up; up = up.parentElement) if (clips(up)) boxes.push(up)
    return boxes
  }
  const find = (at: string): Element | null => {
    try {
      return at === "" ? html : doc.querySelector(at)
    } catch {
      return null
    }
  }
  const under = ([x, y]: Point) =>
    doc.elementFromPoint(Math.min(win.innerWidth - 1, Math.max(0, x)), Math.min(win.innerHeight - 1, Math.max(0, y)))
  const originOf = (el: Element): Point => {
    const { left, top } = el.getBoundingClientRect()
    return el === root() ? [left, top] : [left - el.scrollLeft, top - el.scrollTop]
  }
  const pin = (at: Point, around: { left: number; top: number; right: number; bottom: number }) => {
    let el = under([(around.left + around.right) / 2, (around.top + around.bottom) / 2]) ?? html
    for (const box of boxesOf(el)) {
      const r = box.getBoundingClientRect()
      const whole = around.left <= r.left && around.top <= r.top && around.right >= r.right && around.bottom >= r.bottom
      if (whole && box.parentElement) el = box.parentElement
    }
    const [left, top] = originOf(el)
    return {
      el,
      at: select(el),
      dx: at[0] - left,
      dy: at[1] - top,
      x: at[0] + win.scrollX,
      y: at[1] + win.scrollY,
    }
  }
  return { root, styleOf, clips, boxesOf, find, under, originOf, pin }
}
