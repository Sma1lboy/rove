import { type TextPoint, textPoint } from "../box/text-map.ts"

// The drawn text nearest to a boundary, looking after it or before it.
function beside(node: any, offset: number, after: boolean): TextPoint | null {
  const next = (x: any) => (after ? x.next : x.prev)
  const inside = (x: any): TextPoint | null => {
    if (x.nodeType === 3) return textPoint(x, after ? 0 : x.length)
    for (let c = after ? x.first : x.last; c; c = next(c)) {
      const found = inside(c)
      if (found) return found
    }
    return null
  }
  let at = node.childNodes[after ? offset : offset - 1]
  for (let up = node; !at && up; up = up.parentNode) at = next(up)
  while (at) {
    const found = inside(at)
    if (found) return found
    let up = at
    while (up && !next(up)) up = up.parentNode
    at = up && next(up)
  }
  return null
}

/** Where the app draws a boundary of a range: `start` says which end of it this is. */
export function drawnPoint(node: any, offset: number, start: boolean): TextPoint | null {
  if (node.nodeType === 3) return textPoint(node, offset)
  return beside(node, offset, start) ?? beside(node, offset, !start)
}
