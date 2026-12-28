import type { Mark, Node as PmNode, Schema } from "@tiptap/pm/model"
import type { BlockContent, DefinitionContent, List, ListItem, PhrasingContent, RootContent, Table } from "mdast"
import { type IslandKind, autolinked, isChip, islandKind, rawOf, texRaw } from "./ast.ts"

export interface Origin {
  readonly raw?: string
  readonly marker?: string
  readonly pad?: number
  readonly before?: number
  readonly span?: readonly [from: number, to: number]
}

export type Origins = WeakMap<PmNode, Origin>

export interface Reader {
  readonly schema: Schema
  readonly src: string
  readonly origins: Origins
  readonly cell?: boolean
  readonly base?: number
}

type Flow = RootContent | BlockContent | DefinitionContent

function dedent(node: Flow | ListItem, src: string): string | undefined {
  const raw = rawOf(node, src)
  const column = (node.position?.start.column ?? 1) - 1
  if (column === 0) return raw
  const lines = raw.split("\n")
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] as string
    if (line.trim() !== "" && !/^ *$/.test(line.slice(0, column))) return undefined
    lines[i] = line.slice(column)
  }
  return lines.join("\n")
}

const blankBefore = (node: Flow | ListItem, previous: Flow | ListItem | undefined): number | undefined =>
  previous?.position && node.position
    ? Math.max(0, node.position.start.line - previous.position.end.line - 1)
    : undefined

function inline(reader: Reader, nodes: readonly PhrasingContent[], marks: readonly Mark[] = []): PmNode[] {
  const { schema, src } = reader
  const { nodes: N, marks: M } = schema
  const words = (value: string, on: readonly Mark[]): PmNode[] =>
    value.split(/(\n)/).flatMap((piece) => {
      if (!piece) return []
      return piece === "\n" ? (N.softBreak?.create(null, null, on) ?? []) : schema.text(piece, on)
    })
  const under = (name: string, attrs: Record<string, unknown> | null, children: readonly PhrasingContent[]) => {
    const mark = M[name]?.create(attrs)
    return inline(reader, children, mark ? mark.addToSet(marks) : marks)
  }
  return nodes.flatMap((node): PmNode[] => {
    if (reader.cell && node.type === "html" && /^<br\s*\/?>$/i.test(node.value))
      return N.hardBreak ? [N.hardBreak.create(null, null, marks)] : []
    if (isChip(node))
      return [N.chip?.create({ source: rawOf(node, src) || ("value" in node ? node.value : "") }, null, marks)].filter(
        (one): one is PmNode => one !== undefined,
      )
    const tex = texRaw(node)
    if (tex !== null) return words(tex, marks)
    switch (node.type) {
      case "text":
        return words(node.value, marks)
      case "inlineCode":
        return words(node.value, M.code?.create().addToSet(marks) ?? marks)
      case "strong":
        return under("bold", null, node.children)
      case "emphasis":
        return under("italic", null, node.children)
      case "delete":
        return under("strike", null, node.children)
      case "link": {
        const only = node.children.length === 1 ? node.children[0] : undefined
        const literal = only?.type === "text" && !node.title && autolinked(node.url, only.value)
        const first = rawOf(node, src)[0]
        const auto = !literal || first === "[" ? null : first === "<" ? "angle" : "bare"
        return under("link", { href: node.url, title: node.title ?? null, auto }, node.children)
      }
      case "break":
        return N.hardBreak ? [N.hardBreak.create({ spaces: !rawOf(node, src).startsWith("\\") }, null, marks)] : []
      case "image":
        return N.picture
          ? [N.picture.create({ src: node.url, alt: node.alt ?? "", title: node.title ?? null }, null, marks)]
          : []
      default:
        return []
    }
  })
}

const island = (reader: Reader, kind: IslandKind, raw: string): PmNode => {
  const type = reader.schema.nodes.sourceBlock
  if (!type) throw new Error("no source block")
  return type.create({ kind }, raw ? reader.schema.text(raw) : null)
}

class Whole extends Error {
  constructor(readonly kind: IslandKind) {
    super(kind)
  }
}

const table = (reader: Reader, node: Table, quoted: boolean): PmNode => {
  const { schema, src, origins } = reader
  const { tableRow, tableHeader, tableCell, paragraph } = schema.nodes
  const columns = node.children[0]?.children.length ?? 0
  const rows = node.children.map((row, y) => {
    const cells = Array.from({ length: columns }, (_, x) =>
      (y === 0 ? tableHeader : tableCell)?.create(
        { align: node.align?.[x] ?? null },
        paragraph?.create(null, inline({ ...reader, cell: true }, row.children[x]?.children ?? [])),
      ),
    ).filter((cell): cell is PmNode => cell !== undefined)
    const made = (tableRow as NonNullable<typeof tableRow>).create(null, cells)
    if (!quoted) origins.set(made, { raw: rawOf(row, src).trim() })
    return made
  })
  return (schema.nodes.table as NonNullable<typeof tableRow>).create(null, rows)
}

function item(reader: Reader, node: ListItem, previous: ListItem | undefined, quoted: boolean): PmNode {
  const { schema, src, origins } = reader
  const raw = rawOf(node, src)
  const head = /^([-+*]|\d+([.)]))([ \t]*)/.exec(raw)
  const first = node.children[0]
  const pad = head?.[3]?.length ?? 1
  const made = (schema.nodes.listItem as NonNullable<typeof schema.nodes.listItem>).create(
    { checked: node.checked ?? null },
    flow(reader, node.children, quoted),
  )
  origins.set(made, {
    raw: quoted ? undefined : dedent(node, src),
    marker: head?.[2] ?? head?.[1],
    pad: first && first.type !== "code" && pad >= 1 && pad <= 4 ? pad : undefined,
    before: blankBefore(node, previous),
    span: [
      (node.position?.start.offset ?? 0) - (reader.base ?? 0),
      (node.position?.end.offset ?? 0) - (reader.base ?? 0),
    ],
  })
  return made
}

const list = (reader: Reader, node: List, quoted: boolean): PmNode => {
  const { bulletList, orderedList } = reader.schema.nodes
  const items = node.children.map((one, i) => item(reader, one, node.children[i - 1], quoted))
  const type = (node.ordered ? orderedList : bulletList) as NonNullable<typeof bulletList>
  return type.create(node.ordered ? { start: node.start ?? 1 } : null, items)
}

export function block(reader: Reader, node: Flow, quoted = false): PmNode {
  const { schema, src } = reader
  const need = (name: string) => schema.nodes[name] as NonNullable<(typeof schema.nodes)[string]>
  const kind = islandKind(node, src)
  if (kind) {
    const raw = quoted ? (node.type === "html" ? node.value : undefined) : dedent(node, src)
    if (raw === undefined) throw new Whole(kind)
    return island(reader, kind, raw)
  }
  switch (node.type) {
    case "paragraph":
      return need("paragraph").create(null, inline(reader, node.children))
    case "heading":
      return need("heading").create({ level: node.depth }, inline(reader, node.children))
    case "code":
      return need("codeBlock").create(
        { language: node.lang ?? null, meta: node.meta ?? null },
        node.value ? schema.text(node.value) : null,
      )
    case "blockquote":
      return need("blockquote").create(null, flow(reader, node.children, true))
    case "list":
      return list(reader, node, quoted)
    case "table":
      return table(reader, node, quoted)
    case "thematicBreak":
      return need("horizontalRule").create()
    default:
      throw new Whole("html")
  }
}

function flow(reader: Reader, nodes: readonly (BlockContent | DefinitionContent)[], quoted: boolean): PmNode[] {
  const made = nodes.map((node, i) => {
    if (islandKind(node, reader.src) === "tex") throw new Whole("tex")
    const one = block(reader, node, quoted)
    reader.origins.set(one, {
      raw: quoted || node.type === "table" ? undefined : dedent(node, reader.src),
      before: blankBefore(node, nodes[i - 1]),
    })
    return one
  })
  const paragraph = reader.schema.nodes.paragraph
  return made.length === 0 && paragraph ? [paragraph.create()] : made
}

export function topBlock(reader: Reader, node: RootContent): PmNode {
  try {
    return block(reader, node)
  } catch (err) {
    if (err instanceof Whole) return island(reader, err.kind, rawOf(node, reader.src))
    throw err
  }
}

export const sourceIsland = island
