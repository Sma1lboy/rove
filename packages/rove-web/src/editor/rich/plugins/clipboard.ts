import { Fragment, type Node as PmNode, type Schema, Slice } from "@tiptap/pm/model"
import { Plugin } from "@tiptap/pm/state"
import { plainText } from "../blocks.ts"
import { safeHref, safeImage } from "../links.ts"
import { MarkdownDocument, childrenOf } from "../markdown/document.ts"

function withoutUnsafeLinks(node: PmNode): PmNode[] {
  const { src, alt } = node.attrs
  if (node.type.name === "picture" && (safeHref(src) ?? safeImage(src)) === null)
    return alt ? [node.type.schema.text(alt)] : []
  if (node.isInline)
    return [node.mark(node.marks.filter((mark) => mark.type.name !== "link" || safeHref(mark.attrs.href) !== null))]
  return [node.copy(Fragment.from(childrenOf(node).flatMap(withoutUnsafeLinks)))]
}

export function markdownSlice(schema: Schema, text: string): Slice | null {
  const opened = new MarkdownDocument(schema).open(text.replace(/\r\n?/g, "\n"))
  if ("refused" in opened || opened.nodes.length === 0) return null
  const doc = schema.topNodeType.create(null, opened.nodes.flatMap(withoutUnsafeLinks))
  const open = (node: PmNode | null) => (node?.type.name === "paragraph" ? 1 : 0)
  return new Slice(doc.content, open(doc.firstChild), open(doc.lastChild))
}

export function sliceMarkdown(schema: Schema, slice: Slice): string {
  const { content } = slice
  const { paragraph, bulletList, table } = schema.nodes
  const first = content.firstChild
  if (!first || !paragraph) return ""
  if (content.childCount === 1 && first.type.spec.code && (slice.openStart || slice.openEnd)) return plainText(first)
  const wrapped = first.isInline
    ? [paragraph.create(null, content)]
    : first.type.name === "listItem"
      ? [bulletList?.create(null, content)]
      : first.type.name === "tableRow"
        ? [table?.create(null, content)]
        : childrenOf(schema.topNodeType.create(null, content))
  const doc = schema.topNodeType.create(
    null,
    wrapped.filter((node): node is PmNode => node !== undefined),
  )
  return new MarkdownDocument(schema).save(doc).replace(/\n$/, "")
}

const BLOCK = "p,div,li,pre,h1,h2,h3,h4,h5,h6,blockquote"

export function tidyHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html")
  for (const el of doc.querySelectorAll("script,style,template,iframe,object,embed,svg,math,meta,link,title"))
    el.remove()
  for (const cell of doc.querySelectorAll("td,th")) {
    for (const el of cell.querySelectorAll(BLOCK)) if (el.nextSibling) el.after(doc.createElement("br"))
    for (const el of cell.querySelectorAll(BLOCK)) el.replaceWith(...el.childNodes)
  }
  return doc.body.innerHTML
}

export const clipboardPlugin = (schema: Schema): Plugin =>
  new Plugin({
    props: {
      transformPastedHTML: tidyHtml,
      clipboardTextSerializer: (slice) => sliceMarkdown(schema, slice),
      clipboardTextParser: (text, $context, plain) => {
        const whole = plain || $context.parent.type.spec.code ? null : markdownSlice(schema, text)
        return whole ?? (null as unknown as Slice)
      },
      handlePaste(view, event) {
        const data = event.clipboardData
        const text = data?.getData("text/plain")
        const code = data?.types.includes("vscode-editor-data") ?? false
        if (!text || !code || view.state.selection.$from.parent.type.spec.code) return false
        return view.pasteText(text)
      },
    },
  })
