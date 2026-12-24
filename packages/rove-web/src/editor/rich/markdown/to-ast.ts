import type { Mark, Node as PmNode } from "@tiptap/pm/model"
import type { BlockContent, ListItem, PhrasingContent, TableCell, TableRow } from "mdast"
import type { Origin, Origins } from "./from-ast.ts"

export interface Kept extends Origin {
  readonly spaces?: boolean
  readonly aligned?: boolean
}

export interface Writer {
  readonly origins: Origins
  readonly reuse: boolean
}

const WRAP: Record<string, "strong" | "emphasis" | "delete"> = { bold: "strong", italic: "emphasis", strike: "delete" }

interface Leaf {
  node: PhrasingContent
  marks: readonly Mark[]
}

const verbatim = (value: string): PhrasingContent => ({ type: "html", value })

const outer = (leaf: Leaf | undefined, mark: Mark): boolean => leaf?.marks.some((one) => one.eq(mark)) ?? false

function wrap(leaves: readonly Leaf[]): PhrasingContent[] {
  const out: PhrasingContent[] = []
  for (let i = 0; i < leaves.length; ) {
    const leaf = leaves[i] as Leaf
    let best: Mark | undefined
    let end = i
    for (const mark of leaf.marks) {
      let j = i + 1
      while (outer(leaves[j], mark)) j++
      const auto = (one: Mark | undefined) => one?.type.name === "link" && one.attrs.auto !== null
      if (j > end || (j === end && (auto(best) || (mark.type.name === "link" && !auto(mark))))) {
        best = mark
        end = j
      }
    }
    if (!best) {
      const last = out[out.length - 1]
      if (leaf.node.type === "text" && last?.type === "text") last.value += leaf.node.value
      else out.push(leaf.node.type === "text" ? { ...leaf.node } : leaf.node)
      i++
      continue
    }
    const mark = best
    const inside = leaves.slice(i, end).map((one) => ({ ...one, marks: one.marks.filter((m) => !m.eq(mark)) }))
    out.push(wrapped(mark, inside, leaves[end]))
    i = end
  }
  return out
}

function wrapped(mark: Mark, leaves: readonly Leaf[], next: Leaf | undefined): PhrasingContent {
  const children = wrap(leaves)
  const kind = WRAP[mark.type.name]
  if (kind) return { type: kind, children }
  const { href, title, auto } = mark.attrs as { href?: string; title?: string | null; auto?: string | null }
  const only = children.length === 1 ? children[0] : undefined
  if (auto && !title && only?.type === "text") {
    const same = [only.value, `http://${only.value}`, `mailto:${only.value}`].includes(href ?? "")
    const glued = next?.node.type === "text" && !/^[\s!-/:-@[-`{-~]/.test(next.node.value)
    if (same && auto === "bare" && glued) return verbatimLink(href ?? "", children)
    if (same) return { type: "link", url: href ?? "", children, data: { auto } as never }
  }
  return { type: "link", url: href ?? "", title: title ?? null, children } as PhrasingContent
}

const verbatimLink = (url: string, children: PhrasingContent[]): PhrasingContent =>
  ({ type: "link", url, children, data: { auto: "angle" } }) as never

const isSpace = (leaf: Leaf): boolean => leaf.node.type === "text" && /^\s*$/.test(leaf.node.value)

function hoistBlanks(leaves: Leaf[]): Leaf[] {
  const split = leaves.flatMap((leaf): Leaf[] => {
    if (leaf.node.type !== "text" || !leaf.marks.some((mark) => WRAP[mark.type.name])) return [leaf]
    return leaf.node.value
      .split(/(^\s+|\s+$)/)
      .filter(Boolean)
      .map((value) => ({ node: { type: "text", value }, marks: leaf.marks }))
  })
  return split.map((leaf, i) => {
    if (!isSpace(leaf)) return leaf
    const reaches = (mark: Mark, step: 1 | -1): boolean => {
      for (let j = i + step; split[j] && outer(split[j], mark); j += step) if (!isSpace(split[j] as Leaf)) return true
      return false
    }
    return {
      ...leaf,
      marks: leaf.marks.filter((mark) => !WRAP[mark.type.name] || (reaches(mark, 1) && reaches(mark, -1))),
    }
  })
}

function trimEdges(leaves: Leaf[]): Leaf[] {
  const out = [...leaves]
  const cut = (at: () => number, edge: RegExp) => {
    for (let leaf = out[at()]; leaf?.node.type === "text" || leaf?.node.type === "break"; leaf = out[at()]) {
      const value = leaf.node.type === "text" ? leaf.node.value.replace(edge, "") : ""
      if (value) {
        out[at()] = { ...leaf, node: { type: "text", value } }
        return
      }
      out.splice(at(), 1)
    }
  }
  cut(() => 0, /^[ \t\n]+/)
  cut(() => out.length - 1, /[ \t\n]+$/)
  return out.map((leaf, i) => {
    if (leaf.node.type !== "text") return leaf
    let { value } = leaf.node
    if (/^[ \t]/.test(value) && (out[i - 1]?.node.type === "break" || endsLine(out[i - 1]))) value = value.trimStart()
    value = value.replace(/[ \t]*\n[ \t]*/g, "\n")
    return { ...leaf, node: { type: "text", value } }
  })
}

const endsLine = (leaf: Leaf | undefined): boolean => leaf?.node.type === "text" && leaf.node.value.endsWith("\n")

function inline(parent: PmNode, breaks: "keep" | "space" | "tag"): PhrasingContent[] {
  const leaves: Leaf[] = []
  let code: { value: string; marks: readonly Mark[] } | null = null
  const flush = () => {
    const type = code && breaks === "tag" && /\\\|/.test(code.value) ? "text" : "inlineCode"
    if (code) leaves.push({ node: { type, value: code.value }, marks: code.marks })
    code = null
  }
  for (const node of kids(parent)) {
    const name = node.type.name
    const soft = breaks === "keep" ? "\n" : " "
    const text = node.isText ? (node.text ?? "") : name === "softBreak" ? soft : null
    const inCode = node.marks.some((mark) => mark.type.name === "code")
    const marks = node.marks.filter((mark) => mark.type.name !== "code")
    if (inCode && text !== null) {
      const same = code && code.marks.length === marks.length && code.marks.every((mark) => mark.isInSet(marks))
      if (code && same) code.value += text
      else {
        flush()
        code = { value: text, marks }
      }
      continue
    }
    flush()
    if (text !== null) leaves.push({ node: { type: "text", value: text }, marks })
    else if (name === "chip") leaves.push({ node: verbatim(String(node.attrs.source)), marks })
    else if (name === "picture") {
      const { src, alt, title } = node.attrs as { src: string; alt: string; title: string | null }
      leaves.push({ node: { type: "image", url: src, alt, title }, marks })
    } else if (name === "hardBreak")
      leaves.push({
        node:
          breaks === "tag"
            ? verbatim("<br>")
            : breaks === "space"
              ? { type: "text", value: " " }
              : ({ type: "break", data: { spaces: node.attrs.spaces === true } } as PhrasingContent),
        marks,
      })
  }
  flush()
  return wrap(trimEdges(hoistBlanks(leaves)))
}

const kids = (node: PmNode): PmNode[] => Array.from({ length: node.childCount }, (_, i) => node.child(i))

export const isBlank = (node: PmNode): boolean => node.type.name === "paragraph" && inline(node, "keep").length === 0

function flow(writer: Writer, parent: PmNode): BlockContent[] {
  return kids(parent)
    .filter((node) => !isBlank(node))
    .map((node) => {
      const made = blockAst(writer, node)
      const origin = writer.origins.get(node)
      const kept: Kept = { ...(made.data as Kept | undefined), before: writer.reuse ? origin?.before : undefined }
      if (writer.reuse && origin?.raw !== undefined) made.data = { ...kept, raw: origin.raw } as never
      else made.data = kept as never
      return made
    })
}

function listAst(writer: Writer, node: PmNode): BlockContent {
  const { origins, reuse } = writer
  const ordered = node.type.name === "orderedList"
  const rows = kids(node)
  const known = rows.map((row) => origins.get(row)).filter((one): one is Origin => one !== undefined)
  const written = known.filter((one) => one.raw !== undefined)
  const right = (one: Origin) => /[.)]/.test(one.marker ?? "") === ordered && one.marker !== undefined
  const marker = known.find(right)?.marker
  const pad = known.find((one) => one.pad !== undefined)?.pad
  const gaps = known.map((one) => one.before).filter((one): one is number => one !== undefined)
  const usual = gaps[0] ?? 0
  const start = ordered ? Number(node.attrs.start ?? 1) : null
  const children = rows.map((row, i): ListItem => {
    const origin = origins.get(row)
    const kept: Kept = { before: reuse && origin?.before !== undefined ? origin.before : usual }
    const raw = reuse && origin && right(origin) && origin.marker === marker ? origin.raw : undefined
    const numbered = raw !== undefined && ordered ? renumber(raw, (start ?? 1) + i, rows.length, written) : raw
    const checked = typeof row.attrs.checked === "boolean" ? row.attrs.checked : null
    return {
      type: "listItem",
      checked,
      spread: false,
      children: flow(writer, row),
      data: (numbered === undefined ? kept : { ...kept, raw: numbered }) as never,
    }
  })
  const fixed = ordered && sameNumbers(written)
  return {
    type: "list",
    ordered,
    start,
    spread: false,
    children,
    data: { marker, pad, fixed } as never,
  }
}

const numberOf = (raw: string | undefined): string | undefined => /^\d+/.exec(raw ?? "")?.[0]

const sameNumbers = (known: readonly Origin[]): boolean =>
  known.length > 1 && known.every((one) => one.raw !== undefined && numberOf(one.raw) === numberOf(known[0]?.raw))

function renumber(raw: string, want: number, rows: number, known: readonly Origin[]): string | undefined {
  const own = numberOf(raw)
  if (own === undefined || sameNumbers(known) || Number(own) === want || (own.length > 1 && own[0] === "0")) return raw
  const inOrder = known.every(
    (one, i) => i === 0 || Number(numberOf(one.raw)) === Number(numberOf(known[i - 1]?.raw)) + 1,
  )
  if (!inOrder && known.length === rows) return raw
  return own.length === String(want).length ? raw.replace(/^\d+/, String(want)) : undefined
}

function tableAst(writer: Writer, node: PmNode): BlockContent {
  const rows = kids(node)
  const head = rows[0]
  return {
    type: "table",
    align: head ? kids(head).map((cell) => cell.attrs.align ?? null) : [],
    children: rows.map((row): TableRow => {
      const raw = writer.reuse ? writer.origins.get(row)?.raw : undefined
      return {
        type: "tableRow",
        data: { raw } as never,
        children: kids(row).map(
          (cell): TableCell => ({
            type: "tableCell",
            children: cell.firstChild ? inline(cell.firstChild, "tag") : [],
          }),
        ),
      }
    }),
  }
}

export function blockAst(writer: Writer, node: PmNode): BlockContent {
  switch (node.type.name) {
    case "heading":
      return { type: "heading", depth: node.attrs.level, children: inline(node, "space") } as unknown as BlockContent
    case "codeBlock": {
      const { language, meta } = node.attrs as { language: string | null; meta: string | null }
      return { type: "code", lang: language, meta: language ? meta : null, value: node.textContent }
    }
    case "blockquote":
      return { type: "blockquote", children: flow(writer, node) }
    case "bulletList":
    case "orderedList":
      return listAst(writer, node)
    case "table":
      return tableAst(writer, node)
    case "horizontalRule":
      return { type: "thematicBreak" }
    case "sourceBlock":
      return { type: "html", value: node.textContent }
    default:
      return { type: "paragraph", children: inline(node, "keep") }
  }
}
