import type { List, Nodes, Root, RootContent, Table } from "mdast"
import { type Part, type Piece, piecesOf } from "../../../transcript/markdown/pieces.ts"
import { LONG_CHARS } from "../../beginning.ts"
import { parseAst } from "./ast.ts"

function move(node: Nodes, offset: number, line: number): void {
  if (node.position)
    for (const point of [node.position.start, node.position.end]) {
      point.offset = (point.offset ?? 0) + offset
      point.line += line
    }
  if ("children" in node) for (const child of node.children) move(child, offset, line)
}

export class LongParse {
  private readonly root: Root = { type: "root", children: [] }
  private readonly todo: { readonly part: Part; readonly piece: Piece; readonly first: boolean }[] = []
  private readonly starts: number[] = [0]
  private at = 0
  private refused = false

  constructor(
    readonly text: string,
    parts: readonly Part[] | null = text.length < LONG_CHARS ? null : piecesOf(text),
  ) {
    this.refused = parts === null || text.includes("\uFEFF")
    if (!parts || this.refused) return
    for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) this.starts.push(i + 1)
    this.starts.push(text.length + 1)
    for (const part of parts) part.pieces.forEach((piece, i) => this.todo.push({ part, piece, first: i === 0 }))
  }

  get done(): boolean {
    return this.refused || this.at >= this.todo.length
  }

  step(): void {
    const next = this.todo[this.at]
    if (this.done || !next) return
    this.at++
    const { part, piece, first } = next
    const head =
      part.kind === "table" ? part.head.slice(0, part.head.indexOf("\n", part.head.indexOf("\n") + 1) + 1) : ""
    const from = this.starts[piece.from - 1] as number
    const length = head.length + (this.starts[piece.to] as number) - 1 - from
    const nodes = parseAst(piece.text).children.filter((node) => (node.position?.start.offset ?? 0) < length)
    for (const node of nodes) move(node, from - head.length, piece.skip)
    if (first || part.kind === "plain") this.root.children.push(...nodes)
    else this.join(nodes)
  }

  private join(nodes: RootContent[]): void {
    const last = this.root.children.at(-1)
    const [more] = nodes
    if (nodes.length !== 1 || !more || last?.type !== more.type || !(last.type === "list" || last.type === "table")) {
      this.refused = true
      return
    }
    if (last.type === "list") {
      const list = more as List
      last.children.push(...list.children)
      last.spread ||= list.spread
    } else last.children.push(...(more as Table).children.slice(1))
    if (last.position && more.position) last.position.end = more.position.end
  }

  finish(): Root {
    while (!this.done) this.step()
    if (this.refused) return parseAst(this.text)
    return this.root
  }
}
