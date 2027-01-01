import { type Edges, touches } from "./geometry.ts"

export interface Run {
  readonly text: string
  readonly box: Edges
  readonly from: number
  readonly to: number
}

const SPACE = /[ \t\n\r\f]+/g

const around = (rects: Iterable<DOMRect>): Edges | null => {
  let box: Edges | null = null
  for (const r of rects) {
    if (r.width === 0 && r.height === 0) continue
    box = box
      ? {
          left: Math.min(box.left, r.left),
          top: Math.min(box.top, r.top),
          right: Math.max(box.right, r.right),
          bottom: Math.max(box.bottom, r.bottom),
        }
      : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  }
  return box
}

export function runsOf(node: Text, cs: CSSStyleDeclaration, view: Edges, letter: boolean): Run[] {
  const { data } = node
  const range = node.ownerDocument.createRange()
  const upright = !cs.writingMode.startsWith("horizontal")
  const keeps = /pre|break-spaces/.test(cs.whiteSpace)
  const rectsOf = (from: number, to: number) => {
    range.setStart(node, from)
    range.setEnd(node, to)
    return range.getClientRects()
  }
  const rowOf = (r: Edges) => (upright ? r.left : r.top)
  const placeOf = (i: number): number | null => {
    const rects = rectsOf(i, i + 1)
    const r = rects[rects.length - 1]
    return r && r.width + r.height > 0 && (upright ? r.height : r.width) > 0 ? rowOf(r) : null
  }
  const runs: Run[] = []
  const add = (from: number, to: number) => {
    const raw = data.slice(from, to)
    const start = from + (raw.length - raw.replace(/^[ \t\n\r\f]+/, "").length)
    const text = raw.trim() === "" ? "" : raw.replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g, "")
    if (text === "") return
    const box = around(rectsOf(start, start + text.length))
    if (!box || !touches(box, view, 24)) return
    runs.push({ text: keeps ? text : text.replace(SPACE, " "), box, from: start, to: start + text.length })
  }
  const parts = (from: number, to: number) => {
    const words = cs.textAlign === "justify" || data.slice(from, to).includes("\t")
    if (!words) return add(from, to)
    for (const word of data.slice(from, to).matchAll(/[^ \t\n\r\f]+/g))
      add(from + word.index, from + word.index + word[0].length)
  }
  const rows = (from: number, to: number) => {
    const rects = [...rectsOf(from, to)].filter((r) => r.width + r.height > 0)
    const first = rects[0]
    if (!first || !rects.some((r) => touches(r, view, 24))) return
    if (rects.every((r) => Math.abs(rowOf(r) - rowOf(first)) < 1)) return parts(from, to)
    let start = from
    while (start < to) {
      const row = placeOf(start)
      if (row === null) {
        start++
        continue
      }
      const same = (i: number) => {
        for (let j = i; j > start; j--) {
          const now = placeOf(j)
          if (now !== null) return Math.abs(now - row) < 1
        }
        return true
      }
      let good = start
      let step = 16
      while (good + step < to && same(good + step)) {
        good += step
        step *= 2
      }
      let bad = Math.min(to, good + step)
      if (bad === to && same(to - 1)) good = to - 1
      else
        while (bad - good > 1) {
          const mid = (good + bad) >> 1
          if (same(mid)) good = mid
          else bad = mid
        }
      parts(start, good + 1)
      start = good + 1
    }
  }
  let from = 0
  if (letter) {
    from = data.search(/\S/)
    if (from < 0) return []
    const first = [...data.slice(from)][0]?.length ?? 1
    add(from, from + first)
    from += first
  }
  if (keeps) {
    const lines = [...data.slice(from).matchAll(/[^\n]+/g)].map((line) => [
      from + line.index,
      from + line.index + line[0].length,
    ])
    const seen = (first: number, last: number): void => {
      const [start, end] = [lines[first]?.[0], lines[last]?.[1]]
      if (start === undefined || end === undefined) return
      if (first === last) {
        rows(start, end)
        return
      }
      range.setStart(node, start)
      range.setEnd(node, end)
      if (!touches(range.getBoundingClientRect(), view, 24)) return
      const half = (first + last) >> 1
      seen(first, half)
      seen(half + 1, last)
    }
    seen(0, lines.length - 1)
  } else rows(from, data.length)
  return runs
}

export const hyphened = (node: Text, run: Run, cs: CSSStyleDeclaration): boolean => {
  const next = node.data.slice(run.to, run.to + 1)
  if (run.text.endsWith("\u00ad")) return next !== ""
  return cs.hyphens === "auto" && /\p{L}$/u.test(run.text) && /^\p{Ll}/u.test(next)
}

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/
const STRONG = /\p{L}/u

export function leaned(node: Text, run: Run, cs: CSSStyleDeclaration): string {
  if (cs.direction !== "rtl" && !RTL.test(run.text)) return run.text
  const sign = (text: string) => (RTL.test(text) ? "\u200f" : "\u200e")
  const before = node.data.slice(Math.max(0, run.from - 80), run.from).match(/\p{L}(?=\P{L}*$)/u)?.[0]
  const after = node.data.slice(run.to, run.to + 80).match(STRONG)?.[0]
  return `${before ? sign(before) : ""}${run.text}${after ? sign(after) : ""}`
}
