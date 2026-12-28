import { later } from "../box/flush.ts"
import { S } from "../box/state.ts"
import { textPoint } from "../box/text-map.ts"
import { colour } from "../css/colour.ts"
import { subst } from "../css/variables.ts"
import { document } from "../dom/document.ts"
import { composed, picked } from "./editing-input.ts"
import { hostOf, spotOf } from "./editing-place.ts"

const DEFAULT_WASH = "#3b82f655"
let drawn: { host: any; id: number; said: string } | null = null

const taught = new WeakMap<any, number>()

export function teach(host: any): boolean {
  if (!host?.bx) return false
  if (taught.get(host) !== host.bx.id) {
    taught.set(host, host.bx.id)
    S.ops.push(["edit", host.bx.id])
  }
  return true
}

function marksOf(range: any): [number, number, number, number][] {
  const parts = new Map<number, [number, number]>()
  for (const node of range.textNodes()) {
    if (!node.parentElement?.C || node.parentElement.C.inh.v["user-select"] === "none") continue
    const from = textPoint(node, node === range.startContainer ? range.startOffset : 0)
    const to = textPoint(node, node === range.endContainer ? range.endOffset : node.str.length)
    if (!from || !to || to.at <= from.at) continue
    const was = parts.get(from.id)
    parts.set(from.id, was ? [Math.min(was[0], from.at), Math.max(was[1], to.at)] : [from.at, to.at])
  }
  return [...parts].map(([id, [a, z]]) => [id, a, z, 0])
}

function markComposition(marks: [number, number, number, number][]) {
  const c = composed()
  if (!c?.text || !c.node.isConnected) return
  const [from, to] = [textPoint(c.node, c.from), textPoint(c.node, c.from + c.text.length)]
  if (from && to) marks.push([from.id, from.at, to.at, 1])
}

export function paint() {
  const range = picked()
  const host = range && hostOf(range.commonAncestorContainer)
  if (drawn && (drawn.host !== host || drawn.id !== host?.bx?.id)) {
    if (drawn.host.isConnected && drawn.host.bx?.id === drawn.id)
      S.ops.push(["edit-marks", drawn.id, null, "#000", "#000", []])
    drawn = null
  }
  if (!host || !teach(host)) return
  const { color, "caret-color": caretColour } = host.C.inh.v
  const ink = colour(caretColour, color) ?? color
  const wash = colour(subst("var(--doc-selection)", host.C), color) ?? DEFAULT_WASH
  const marks = range.collapsed ? [] : marksOf(range)
  markComposition(marks)
  const spot = range.collapsed ? spotOf({ node: range.startContainer, offset: range.startOffset }) : null
  const caret = spot && [spot.id, spot.at, spot.left, spot.top, spot.right, spot.height]
  const op = [caret, ink, wash, marks]
  const said = JSON.stringify(op)
  if (drawn?.said === said) return
  drawn = { host, id: host.bx.id, said }
  S.ops.push(["edit-marks", host.bx.id, ...op])
}

export function install() {
  const before = S.beforeSend
  S.beforeSend = () => {
    if (drawn || hostOf((document as any).activeElement)) paint()
    before?.()
  }
}

export const repaint = later
