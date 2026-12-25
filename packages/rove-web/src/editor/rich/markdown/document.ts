import type { Node as PmNode, Schema } from "@tiptap/pm/model"
import { Selection } from "@tiptap/pm/state"
import type { BlockContent, RootContent } from "mdast"
import { mixedLineEndings } from "../../mixed-endings.ts"
import { isDefinition, islandKind, meanings, parseAst } from "./ast.ts"
import { type Origins, sourceIsland, topBlock } from "./from-ast.ts"
import { type Part, type Range, linesAt } from "./lines.ts"
import { LongParse } from "./parse-long.ts"
import { type Style, delimiterRow, printBlock, withoutNeedlessEscapes } from "./print.ts"
import { columnsOf, styleOf } from "./style.ts"
import { blockAst, isBlank } from "./to-ast.ts"

interface Piece {
  readonly raw: string
  readonly gap: string
  readonly node: PmNode
}

export type OpenResult = { readonly nodes: readonly PmNode[] } | { readonly refused: "lineEndings" }

const LONG_LIST = 40
const FRONTMATTER = /^---[ \t]*\n(?=[ \t]*\S)(?:[\s\S]*?\n)?---[ \t]*(?=\n|$)/

function readable(full: string) {
  const bom = full.startsWith("\uFEFF") ? "\uFEFF" : ""
  const text = full.slice(bom.length)
  const crlf = text.includes("\r\n")
  const src = crlf ? text.replaceAll("\r\n", "\n") : text
  const front = FRONTMATTER.exec(src)?.[0] ?? ""
  return { bom, crlf, src, front, body: front ? " ".repeat(front.length).concat(src.slice(front.length)) : src }
}

export const readAhead = (full: string): LongParse => new LongParse(readable(full).body)

const isIsland = (node: PmNode): boolean => node.type.name === "sourceBlock"
export const childrenOf = (doc: PmNode): PmNode[] => Array.from({ length: doc.childCount }, (_, i) => doc.child(i))

function shown(reader: Parameters<typeof topBlock>[0], node: RootContent, raw: string): PmNode {
  const made = topBlock(reader, node)
  return isBlank(made) && raw.trim() ? sourceIsland(reader, "reference", raw) : made
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

export class MarkdownDocument {
  private lead = ""
  private pieces: Piece[] = []
  private crlf = false
  private bom = ""
  private style: Style = {}
  private readonly origins: Origins = new WeakMap()
  private readonly printed = new WeakMap<PmNode, { raw: string; key: string }>()

  constructor(private readonly schema: Schema) {}

  open(full: string, ahead?: LongParse): OpenResult {
    if (mixedLineEndings(full)) return { refused: "lineEndings" }
    const { bom, crlf, src, front, body } = readable(full)
    this.bom = bom
    const held = new Map<string, PmNode[]>()
    for (const { raw, node } of this.pieces) held.set(raw, [...(held.get(raw) ?? []), node])
    const root = (ahead?.text === body ? ahead : new LongParse(body)).finish()
    const reader = { schema: this.schema, src, origins: this.origins }
    const marks: { from: number; to: number; make: () => PmNode }[] = []
    if (front) marks.push({ from: 0, to: front.length, make: () => sourceIsland(reader, "frontmatter", front) })
    for (const node of root.children) {
      const start = node.position?.start.offset ?? 0
      const line = src.lastIndexOf("\n", start - 1) + 1
      const from = /^[ \t]*$/.test(src.slice(line, start)) && line >= front.length ? line : start
      const to = node.position?.end.offset ?? start
      const kind = islandKind(node, src)
      const previous = marks[marks.length - 1]
      if (kind && isDefinition(node) && previous && /^\n?$/.test(src.slice(previous.to, from))) {
        const before = previous.make()
        if (isIsland(before) && before.attrs.kind === kind) {
          marks[marks.length - 1] = {
            from: previous.from,
            to,
            make: () => sourceIsland(reader, kind, src.slice(previous.from, to)),
          }
          continue
        }
      }
      marks.push({
        from,
        to,
        make: () =>
          kind
            ? sourceIsland(reader, kind, src.slice(from, to))
            : shown({ ...reader, base: from }, node, src.slice(from, to)),
      })
    }
    this.crlf = crlf
    this.style = styleOf(root, src)
    this.lead = src.slice(0, marks[0]?.from ?? src.length)
    this.pieces = marks.map(({ from, to, make }, i) => {
      const raw = src.slice(from, to)
      return { raw, gap: src.slice(to, marks[i + 1]?.from ?? src.length), node: held.get(raw)?.shift() ?? make() }
    })
    return { nodes: this.pieces.map((piece) => piece.node) }
  }

  private definitions(nodes: readonly PmNode[]): string {
    const all = nodes.filter((node) => isIsland(node) && /^(?:definition|footnote)$/.test(node.attrs.kind))
    return all.map((node) => `\n\n${node.textContent}`).join("")
  }

  private slots(nodes: readonly PmNode[]): (number | undefined)[] {
    const at = new Map(this.pieces.map((piece, i) => [piece.node, i]))
    const slots: (number | undefined)[] = nodes.map((node) => at.get(node))
    const taken = new Set(slots.filter((one) => one !== undefined))
    let after = -1
    nodes.forEach((node, i) => {
      const own = slots[i]
      if (own !== undefined) {
        after = Math.max(after, own)
        return
      }
      const until = slots.slice(i + 1).find((one) => one !== undefined && one > after) ?? this.pieces.length
      for (let k = after + 1; k < until; k++)
        if (!taken.has(k) && this.pieces[k]?.node.eq(node)) {
          slots[i] = k
          after = k
          taken.add(k)
          return
        }
    })
    let last = -1
    nodes.forEach((_, i) => {
      const own = slots[i]
      if (own !== undefined) {
        last = own
        return
      }
      const until = slots.slice(i + 1).find((one) => one !== undefined && one > last) ?? this.pieces.length
      if (last + 1 < until && !taken.has(last + 1)) {
        last++
        slots[i] = last
      }
    })
    return slots
  }

  private print(node: PmNode, near: Piece | undefined, avoid: string | undefined, definitions: string): string {
    const key = JSON.stringify([avoid, definitions])
    const before = this.printed.get(node)
    if (before?.key === key) return before.raw
    const raw = isIsland(node)
      ? node.textContent
      : (this.longList(node, near, definitions) ?? this.render(node, near, avoid, definitions))
    this.printed.set(node, { raw, key })
    return raw
  }

  private longList(node: PmNode, near: Piece | undefined, definitions: string): string | undefined {
    const was = near?.node
    if (!near || was?.type !== node.type || was.childCount < LONG_LIST || !was.sameMarkup(node)) return undefined
    const [old, now] = [was.childCount, node.childCount]
    if (node.type.name === "orderedList" && old !== now) return undefined
    const most = Math.min(old, now)
    let head = 0
    while (head < most && was.child(head) === node.child(head)) head++
    let tail = 0
    while (tail < most - head && was.child(old - 1 - tail) === node.child(now - 1 - tail)) tail++
    head = Math.max(0, head - 1)
    tail = Math.max(0, tail - 1)
    const [first, last] = [this.origins.get(was.child(head)), this.origins.get(was.child(old - 1 - tail))]
    if (!first?.span || !last?.span || head + tail === 0 || old - head - tail < 1) return undefined
    const from = near.raw.lastIndexOf("\n", first.span[0] - 1) + 1
    const raw = near.raw.slice(from, last.span[1])
    const attrs = node.type.name === "orderedList" ? { start: Number(/\d+/.exec(raw)?.[0] ?? 1) } : null
    const part = (list: PmNode) => list.type.create(attrs, childrenOf(list).slice(head, list.childCount - tail))
    const text = this.render(part(node), { raw, gap: "", node: part(was) }, undefined, definitions)
    const marker = (one: string) => /^[ \t]*(?:[-*+]|\d+[.)])/.exec(one)?.[0]
    return marker(text) === marker(raw) ? near.raw.slice(0, from) + text + near.raw.slice(last.span[1]) : undefined
  }

  private render(node: PmNode, near: Piece | undefined, avoid: string | undefined, definitions: string): string {
    const own = near && near.node.type === node.type ? styleOf(parseAst(near.raw), near.raw) : {}
    if (near) this.hint(near.node, node)
    const plain = blockAst({ origins: this.origins, reuse: false }, node)
    const kept = blockAst({ origins: this.origins, reuse: true }, node)
    const want = meanings([plain], "")
    const tail = definitions ? parseAst(definitions).children.length : 0
    const means = (text: string): boolean => {
      const src = text + definitions
      const { children } = parseAst(src)
      return same(meanings(tail ? children.slice(0, -tail) : children, src), want)
    }
    const align = plain.type === "table" ? delimiterRow(plain.align) : ""
    const delimiter = own.delimiter && columnsOf(own.delimiter) === align ? own.delimiter : undefined
    const base: Style = { ...this.style, ...own, grid: own.grid, setext: own.setext, delimiter }
    const other = (ast: BlockContent): BlockContent => {
      if (ast.type !== "list" || !avoid) return ast
      const data = ast.data as { marker?: string } | undefined
      const marker = data?.marker ?? (ast.ordered ? (base.ordered ?? ".") : (base.bullet ?? "-"))
      if (marker !== avoid) return ast
      const swap = { "-": "*", "*": "-", "+": "-", ".": ")", ")": "." }[marker]
      const children = ast.children.map((item) => ({ ...item, data: undefined }))
      return { ...ast, children, data: { ...data, marker: swap } as never }
    }
    const tries: (() => string)[] = [
      () => printBlock(other(kept), base),
      () => printBlock(other(kept), { ...base, emphasis: "*", strong: "*" }),
      () => printBlock(other(plain), base),
      () => printBlock(other(plain), { fence: base.fence, oneLineCode: true }),
      () => printBlock(other(plain), { oneLineCode: true, loose: true }),
      () => printBlock(other(plain), { oneLineCode: true, loose: true, escapeAll: true }),
    ]
    const lead = /^ {1,3}(?=\S)/.exec(near?.raw ?? "")?.[0]
    if (lead) tries.unshift(...tries.slice(0, 2).map((one) => () => one().replace(/^(?=.)/gm, lead)))
    let first: string | undefined
    for (const one of tries) {
      const text = one()
      if (!means(text)) continue
      const clean = withoutNeedlessEscapes(text, means)
      if (!/&#x[0-9a-f]+;/i.test(clean) || /&#x[0-9a-f]+;/i.test(node.textContent)) return clean
      first ??= clean
    }
    return first ?? printBlock(other(plain), { oneLineCode: true, loose: true, escapeAll: true })
  }

  save(doc: PmNode): string {
    const { lead, pieces } = this.compose(doc)
    const text = lead + pieces.map((piece) => piece.raw + piece.gap).join("")
    return this.bom + (this.crlf ? text.replaceAll("\n", "\r\n") : text)
  }

  private compose(doc: PmNode): { lead: string; pieces: Piece[] } {
    const nodes = childrenOf(doc).filter((node) => !isBlank(node))
    const slots = this.slots(nodes)
    const definitions = this.definitions(nodes)
    const pieces: Piece[] = []
    nodes.forEach((node, i) => {
      const slot = slots[i]
      const near = slot === undefined ? undefined : this.pieces[slot]
      const untouched = near && (near.node === node || near.node.eq(node))
      const last = pieces[pieces.length - 1]
      const beside = last && last.node.type === node.type && /List$/.test(node.type.name) ? last.raw : undefined
      const avoid = beside && /^[ \t]*(?:([-*+])|\d+([.)]))/.exec(beside)?.slice(1).find(Boolean)
      const raw = untouched ? near.raw : this.print(node, near, avoid, definitions)
      const next = slots[i + 1]
      const adjacent = near !== undefined && next === (slot as number) + 1
      const tight = adjacent && !near.gap.includes("\n\n") && !/\n[ \t]*\n/.test(near.gap)
      const sameKind = (at: number, one: PmNode | undefined) =>
        one !== undefined && this.pieces[at]?.node.type === one.type
      const fits = !tight || (sameKind(slot as number, node) && sameKind(next as number, nodes[i + 1]))
      const end = this.pieces[this.pieces.length - 1]
      const gap = i === nodes.length - 1 ? (end ? end.gap : "\n") : adjacent && fits ? near.gap : "\n\n"
      pieces.push({ raw, gap, node })
    })
    this.settle(pieces, slots, definitions)
    const lead = nodes.length > 0 && this.pieces.length === 0 && /^\s*$/.test(this.lead) ? "" : this.lead
    return { lead, pieces }
  }

  private settle(pieces: Piece[], slots: readonly (number | undefined)[], definitions: string): void {
    const original = (i: number): boolean => {
      const slot = slots[i]
      const piece = pieces[i]
      return slot !== undefined && piece !== undefined && this.pieces[slot]?.raw === piece.raw
    }
    for (let i = 0; i < pieces.length - 1; i++) {
      const [a, b] = [pieces[i] as Piece, pieces[i + 1] as Piece]
      if (original(i) && original(i + 1) && slots[i + 1] === (slots[i] as number) + 1) continue
      if (/\n[ \t]*\n/.test(a.gap)) continue
      const count = (text: string) => parseAst(text + definitions).children.length
      const joined = count(a.raw + a.gap + b.raw)
      const apart = count(a.raw) + count(b.raw) - (definitions ? count("") : 0)
      if (joined !== apart || !a.gap.includes("\n")) pieces[i] = { ...a, gap: "\n\n" }
    }
  }

  graft(doc: PmNode): void {
    const nodes = childrenOf(doc).filter((node) => !isBlank(node))
    let at = 0
    this.pieces = this.pieces.map((piece) => {
      const found = nodes.findIndex((node, i) => i >= at && node.eq(piece.node))
      if (found < 0) return piece
      at = found + 1
      const node = nodes[found] as PmNode
      this.carry(piece.node, node)
      return { ...piece, node }
    })
  }

  private carry(from: PmNode, to: PmNode): void {
    if (from === to) return
    const origin = this.origins.get(from)
    if (origin) this.origins.set(to, origin)
    if (!from.isTextblock) from.forEach((child, _, i) => this.carry(child, to.child(i)))
  }

  private hint(was: PmNode, now: PmNode): void {
    if (was === now || was.type !== now.type || was.isTextblock) return
    const [old, all] = [was.childCount, now.childCount]
    let head = 0
    while (head < Math.min(old, all) && was.child(head) === now.child(head)) head++
    let tail = 0
    while (tail < Math.min(old, all) - head && was.child(old - 1 - tail) === now.child(all - 1 - tail)) tail++
    if (old - head - tail !== all - head - tail) return
    for (let i = head; i < all - tail; i++) {
      const origin = this.origins.get(was.child(i))
      const { marker, pad, before } = origin ?? {}
      if (origin && !this.origins.has(now.child(i))) this.origins.set(now.child(i), { marker, pad, before })
      this.hint(was.child(i), now.child(i))
    }
  }

  passage(doc: PmNode, { $from, $to }: Pick<Selection, "$from" | "$to">): Range & { readonly source?: string } {
    const blocks = this.blocks(doc)
    const back = $to.depth && $to.parentOffset === 0 && $to.pos > $from.pos
    const $end = (back && Selection.findFrom(doc.resolve($to.before()), -1, true)?.$to) || $to
    const last = blocks.filter(({ pos }) => pos <= $end.pos).at(-1) ?? blocks[0]
    if (!last) return { from: 1, to: 1 }
    const first = blocks.find(({ node, pos }) => pos + node.nodeSize > $from.pos) ?? last
    const holds = ({ node, pos }: Part, at: number) => at > pos && at < pos + node.nodeSize
    const from = holds(first, $from.pos) ? linesAt(first, $from).from : first.line
    const to = Math.max(from, holds(last, $end.pos) ? linesAt(last, $end).to : last.line)
    const edges = $from.parentOffset === 0 && $end.parentOffset === $end.parent.content.size
    if (!edges || $from.sameParent($end)) return { from, to }
    const rows = this.save(doc).split(/\r?\n/)
    return { from, to, source: rows.slice(from - 1, to).join("\n") }
  }

  blocks(doc: PmNode): Part[] {
    const { lead, pieces } = this.compose(doc)
    const starts: number[] = []
    doc.forEach((node, pos) => void (isBlank(node) || starts.push(pos)))
    let next = lead.split("\n").length
    return pieces.map(({ raw, gap, node }, i) => {
      const line = next
      next += (raw + gap).split("\n").length - 1
      return { node, pos: starts[i] as number, raw, line }
    })
  }
}
