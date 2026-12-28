import { runs } from "./text.ts"
import { type Box, type Item, byId } from "./state.ts"
import { isText } from "./tree.ts"

export interface TextPoint {
  id: number
  at: number
}
interface Piece {
  node: any
  from: number
  kept: number[]
}

const SPACE = /\s/

export function keptOf(source: string, drawn: string): number[] {
  const kept: number[] = []
  let i = 0
  for (const unit of drawn.split("")) {
    if (!SPACE.test(unit)) while (i < source.length && SPACE.test(source[i]!)) i++
    kept.push(i++)
  }
  return kept
}

function piecesOf(box: Box): Piece[] {
  const pieces: Piece[] = []
  let from = 0
  runs(box.items!, box.el.C, (node, drawn) => {
    if (node) pieces.push({ node, from, kept: keptOf(node.str, drawn) })
    from += drawn.length
  })
  return pieces
}

export function domPoint({ id, at }: TextPoint): { node: any; offset: number } | null {
  const box = byId.get(id)
  if (!box?.items) return null
  const pieces = piecesOf(box)
  const piece = pieces.find((p) => at <= p.from + p.kept.length) ?? pieces.at(-1)
  if (!piece) return null
  const i = Math.min(at - piece.from, piece.kept.length)
  const offset = i < piece.kept.length ? piece.kept[i]! : (piece.kept.at(-1) ?? -1) + 1
  return { node: piece.node, offset }
}

const boxesOf = (el: any): Box[] => [...(el.bx?.items ? [el.bx] : []), ...(el.anon ?? []).filter((b: Box) => b.items)]

const holds = (items: Item[], node: any) => items.some((x: any) => x === node || (!isText(x) && x.contains?.(node)))

export function textPoint(node: any, offset: number): TextPoint | null {
  for (let up = node.parentElement; up; up = up.parentElement)
    for (const box of boxesOf(up)) {
      if (!holds(box.items!, node)) continue
      const piece = piecesOf(box).find((p) => p.node === node)
      if (!piece) return null
      const i = piece.kept.findIndex((source) => source >= offset)
      return { id: box.id, at: piece.from + (i < 0 ? piece.kept.length : i) }
    }
  return null
}
