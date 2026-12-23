import type { Node as PmNode, ResolvedPos } from "@tiptap/pm/model"
import type { Nodes } from "mdast"
import { parseAst } from "./ast.ts"

export interface Range {
  readonly from: number
  readonly to: number
}
export interface Part {
  readonly node: PmNode
  readonly pos: number
  readonly raw: string
  readonly line: number
}
export interface TextLines extends Range {
  readonly node: PmNode
  readonly pos: number
}

const breaks = (text: string): number => text.split("\n").length - 1
const whole = ({ raw, line }: Part): Range => ({ from: line, to: line + breaks(raw) })

export function itemsOf(list: Part): Part[] | null {
  if (!/List$/.test(list.node.type.name)) return null
  const rows = list.raw.split("\n")
  const most = /^ */.exec(list.raw)?.[0].length ?? 0
  const starts = rows.flatMap((row, i) => {
    const indent = /^( *)(?:[-*+]|\d{1,9}[.)])(?=\s|$)/.exec(row)?.[1]
    return indent !== undefined && indent.length <= most ? [i] : []
  })
  if (starts.length !== list.node.childCount) return null
  const out: Part[] = []
  list.node.forEach((node, offset, i) => {
    const start = starts[i] as number
    out.push({
      node,
      pos: list.pos + 1 + offset,
      raw: rows.slice(start, starts[i + 1]).join("\n"),
      line: list.line + start,
    })
  })
  return out
}

const childOf = (ast: Nodes | undefined, i: number): Nodes | undefined =>
  ast && "children" in ast ? ast.children[i] : undefined
const placed = (ast: Nodes | undefined, line: number, otherwise: Range): Range =>
  ast?.position ? { from: line + ast.position.start.line - 1, to: line + ast.position.end.line - 1 } : otherwise

export function rowsBefore(block: PmNode, end = block.content.size): number {
  let rows = 0
  block.nodesBetween(0, end, (node, pos) => {
    if (node.isText) rows += breaks((node.text as string).slice(0, end - pos))
    else if (/^(?:soft|hard)Break$/.test(node.type.name)) rows++
  })
  return rows
}

export function firstRow(block: PmNode, { from, to }: Range): number | null {
  const extra = to - from - rowsBefore(block)
  if (extra === 0) return from
  return block.type.name === "codeBlock" && (extra === 1 || extra === 2) ? from + 1 : null
}

export function linesAt(block: Part, $at: ResolvedPos): Range {
  const item = $at.depth > 1 ? itemsOf(block)?.[$at.index(1)] : undefined
  const { raw, line } = item ?? block
  let own = whole(block)
  let ast = $at.depth > 1 ? (parseAst(raw).children[0] as Nodes | undefined) : undefined
  for (let depth = 1; depth < $at.depth && ast; depth++) {
    ast = childOf(ast, item && depth === 1 ? 0 : $at.index(depth))
    own = placed(ast, line, own)
  }
  if (!$at.parent.isTextblock) return own
  const first = firstRow($at.parent, own)
  if (first === null) return own
  const row = first + rowsBefore($at.parent, $at.parentOffset)
  return { from: row, to: row }
}

export function textLines(block: Part, wanted: Range): TextLines[] {
  const out: TextLines[] = []
  const walk = (at: PmNode, pos: number, line: number, lines: Range, ast: Nodes | undefined): void => {
    const own = placed(ast, line, lines)
    if (own.from > wanted.to || own.to < wanted.from) return
    if (at.isTextblock) out.push({ node: at, pos, ...own })
    else at.forEach((child, offset, i) => walk(child, pos + 1 + offset, line, own, childOf(ast, i)))
  }
  for (const part of itemsOf(block) ?? [block]) {
    const { from, to } = whole(part)
    if (from > wanted.to || to < wanted.from) continue
    const [read] = part.node.isTextblock ? [] : parseAst(part.raw).children
    walk(part.node, part.pos, part.line, { from, to }, part === block ? read : childOf(read, 0))
  }
  return out
}
