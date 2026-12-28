import type { Definition, FootnoteDefinition, Nodes, PhrasingContent, Root, RootContent } from "mdast"
import { fromMarkdown } from "mdast-util-from-markdown"
import { gfmFromMarkdown } from "mdast-util-gfm"
import { cjkFriendlyExtension } from "micromark-extension-cjk-friendly"
import { gfmStrikethroughCjkFriendly } from "micromark-extension-cjk-friendly-gfm-strikethrough"
import { gfm } from "micromark-extension-gfm"
import { texFromMarkdown, texSyntax } from "../../../transcript/markdown/tex-syntax.ts"

export type IslandKind = "html" | "frontmatter" | "definition" | "footnote" | "table" | "reference" | "comment" | "tex"

const BARE_TASK = /^\[( |x|X)\]$/

function readBareTasks(node: Nodes): void {
  if (!("children" in node)) return
  for (const child of node.children) readBareTasks(child)
  if (node.type !== "listItem" || typeof node.checked === "boolean") return
  const [first] = node.children
  const word = first?.type === "paragraph" && first.children.length === 1 ? first.children[0] : undefined
  const mark = word?.type === "text" ? BARE_TASK.exec(word.value) : null
  if (!mark) return
  node.checked = mark[1] !== " "
  node.children.shift()
}

export function parseAst(text: string): Root {
  const root = fromMarkdown(text, {
    extensions: [gfm(), cjkFriendlyExtension(), gfmStrikethroughCjkFriendly(), texSyntax],
    mdastExtensions: [gfmFromMarkdown(), texFromMarkdown],
  })
  readBareTasks(root)
  return root
}

export const isChip = (node: Nodes): boolean =>
  node.type === "html" ||
  node.type === "linkReference" ||
  node.type === "imageReference" ||
  node.type === "footnoteReference"

export const isDefinition = (node: Nodes): node is Definition | FootnoteDefinition =>
  node.type === "definition" || node.type === "footnoteDefinition"

export function rawOf(node: Nodes, src: string): string {
  const { start, end } = node.position ?? {}
  return src.slice(start?.offset ?? 0, end?.offset ?? 0)
}

const chips = (node: Nodes): Nodes[] =>
  isChip(node) ? [node] : "children" in node ? (node.children as Nodes[]).flatMap(chips) : []

export const texRaw = (node: Nodes): string | null =>
  (node.type as string) === "tex" ? String((node.data as { hProperties: { raw: string } }).hProperties.raw) : null

export function formulasIn(text: string): string[] {
  if (!text.includes("$")) return []
  const found = (node: Nodes): string[] => {
    const raw = texRaw(node)
    if (raw !== null) return [raw]
    return "children" in node ? (node.children as Nodes[]).flatMap(found) : []
  }
  return found(parseAst(text))
}

const escapeWouldEat = (node: Nodes): boolean => {
  const raw = texRaw(node)
  if (raw !== null) return /[\\\n]/.test(raw)
  return "children" in node && (node.children as Nodes[]).some(escapeWouldEat)
}

export function islandKind(node: RootContent, src: string): IslandKind | null {
  if (node.type === "html") return node.value.startsWith("<!--") ? "comment" : "html"
  if ((node.type as string) === "tex") return "tex"
  if (node.type === "definition") return "definition"
  if (node.type === "footnoteDefinition") return "footnote"
  if (node.type === "table") {
    const columns = node.children[0]?.children.length ?? 0
    if (node.children.some((row) => row.children.length > columns)) return "table"
  }
  if (node.type === "blockquote")
    for (const child of node.children) {
      const kind = child.type === "html" ? null : islandKind(child, src)
      if (kind) return kind
    }
  if (node.type === "paragraph" || node.type === "heading" || node.type === "table") {
    if (escapeWouldEat(node)) return "tex"
    const long = chips(node).find((chip) => rawOf(chip, src).includes("\n"))
    if (long) return long.type === "html" ? "html" : "reference"
  }
  return null
}

const MARKS: Partial<Record<Nodes["type"], string>> = { strong: "b", emphasis: "i", delete: "s" }

interface Run {
  text: string
  marks: string
  link: string
}

export const autolinked = (url: string, text: string): boolean =>
  url === text || url === `http://${text}` || url === `mailto:${text}`

function flatten(nodes: readonly PhrasingContent[], src: string, marks: string[], link: string, out: Run[]): void {
  const put = (text: string, more = "") => {
    for (const piece of text.split(/(\s+)/)) {
      if (!piece) continue
      const blank = /^\s+$/.test(piece) && more === ""
      const own = blank ? "" : [...new Set(marks)].sort().join("") + more
      const word = blank ? (piece.includes("\n") ? "\n" : piece) : piece
      const last = out[out.length - 1]
      if (last && last.marks === own && last.link === link) last.text += word
      else out.push({ text: word, marks: own, link })
    }
  }
  for (const node of nodes) {
    const mark = MARKS[node.type]
    const tex = texRaw(node)
    if (tex !== null) put(tex)
    else if (node.type === "text") put(node.value)
    else if (node.type === "inlineCode") put(node.value.replaceAll("\n", " "), "c")
    else if (node.type === "break") put("\u0001", "!")
    else if (node.type === "image") put(JSON.stringify([node.url, node.alt ?? "", node.title ?? ""]), "m")
    else if (isChip(node)) put(node.type === "html" ? node.value : rawOf(node, src), "h")
    else if (node.type === "link") {
      const only = node.children.length === 1 ? node.children[0] : undefined
      const bare = only?.type === "text" && !node.title && autolinked(node.url, only.value)
      flatten(node.children, src, marks, bare ? link : JSON.stringify([node.url, node.title ?? ""]), out)
    } else if (mark && "children" in node) flatten(node.children, src, [...marks, mark], link, out)
  }
}

function runs(nodes: readonly PhrasingContent[], src: string): string[] {
  const out: Run[] = []
  flatten(nodes, src, [], "", out)
  const text = out.map((run) => (run.link || run.marks ? `\u0002${run.marks}\u0002${run.link}\u0003` : "") + run.text)
  return text
    .join("\u0004")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .trim()
    .split("\u0004")
    .filter(Boolean)
}

export function meaning(node: Nodes, src: string): unknown {
  switch (node.type) {
    case "paragraph":
      return ["p", ...runs(node.children, src)]
    case "heading":
      return ["h", node.depth, ...runs(node.children, src)]
    case "code":
      return ["code", node.lang ?? "", node.meta ?? "", node.value]
    case "thematicBreak":
      return ["hr"]
    case "html":
      return ["src", node.value]
    case "table": {
      const columns = node.children[0]?.children.length ?? 0
      return [
        "table",
        Array.from({ length: columns }, (_, i) => node.align?.[i] ?? null),
        ...node.children.map((row) =>
          Array.from({ length: columns }, (_, i) => runs(row.children[i]?.children ?? [], src)),
        ),
      ]
    }
    case "list":
      return [node.ordered ? "ol" : "ul", node.ordered ? (node.start ?? 1) : 0, ...meanings(node.children, src)]
    case "listItem":
      return ["li", node.checked ?? null, ...meanings(node.children, src)]
    case "blockquote":
      return ["quote", ...meanings(node.children, src)]
    case "definition":
    case "footnoteDefinition":
      return ["src", rawOf(node, src)]
    default:
      return [node.type]
  }
}

export const meanings = (nodes: readonly Nodes[], src: string): unknown[] =>
  nodes.map((node) => meaning(node, src)).filter((one) => !(Array.isArray(one) && one.length === 1 && one[0] === "p"))
