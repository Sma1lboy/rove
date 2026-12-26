import {
  type AnyExtension,
  type Extensions,
  type Mark,
  Node,
  type NodeViewRenderer,
  getSchema,
  mergeAttributes,
} from "@tiptap/core"
import { ListItem } from "@tiptap/extension-list"
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table"
import type { Schema } from "@tiptap/pm/model"
import StarterKit from "@tiptap/starter-kit"
import { MD_CODE, MD_LINK } from "../../ui/chat/transcript.ts"
import * as look from "../../ui/controls/rich-text.ts"
import { safeHref, safeImage } from "./links.ts"

const hidden = (value: unknown = null) => ({ default: value, rendered: false })

const SoftBreak = Node.create({
  name: "softBreak",
  inline: true,
  group: "inline",
  selectable: false,
  marks: "_",
  parseHTML: () => [{ tag: "span[data-soft-break]" }],
  renderHTML: () => ["span", { "data-soft-break": "" }, " "],
  renderText: () => " ",
})

const Chip = Node.create({
  name: "chip",
  inline: true,
  group: "inline",
  atom: true,
  marks: "_",
  addAttributes: () => ({ source: { default: "" } }),
  parseHTML: () => [{ tag: "code[data-chip]", getAttrs: (el) => ({ source: el.textContent ?? "" }) }],
  renderHTML: ({ node }) => ["code", { "data-chip": "", class: look.RICH_CHIP }, String(node.attrs.source)],
  renderText: ({ node }) => String(node.attrs.source),
})

const Picture = Node.create({
  name: "picture",
  inline: true,
  group: "inline",
  atom: true,
  marks: "_",
  addAttributes: () => ({ src: { default: "" }, alt: { default: "" }, title: { default: null } }),
  parseHTML: () => [
    {
      tag: "img[src]",
      getAttrs: (el) => {
        const src = el.getAttribute("src") ?? ""
        return (safeHref(src) ?? safeImage(src)) ? null : false
      },
    },
  ],
  renderHTML: ({ node }) => {
    const src = String(node.attrs.src)
    const shown = safeImage(src)
    const label = String(node.attrs.alt || src)
    return shown
      ? ["img", { class: look.RICH_PICTURE, src: shown, alt: label, title: node.attrs.title ?? undefined }]
      : ["span", { "data-picture": "", class: look.RICH_PICTURE_NAME, title: src }, label]
  },
  renderText: ({ node }) => String(node.attrs.alt || node.attrs.src),
})

const SourceBlock = Node.create({
  name: "sourceBlock",
  group: "block",
  content: "text*",
  marks: "",
  code: true,
  defining: true,
  isolating: true,
  addAttributes: () => ({ kind: { default: "html" } }),
  parseHTML: () => [
    {
      tag: "pre[data-source]",
      preserveWhitespace: "full",
      getAttrs: (el) => ({ kind: el.getAttribute("data-source") || "html" }),
    },
  ],
  renderHTML: ({ node }) => ["pre", { "data-source": node.attrs.kind }, ["code", 0]],
})

const Item = ListItem.extend({
  content: "block+",
  addAttributes: () => ({
    checked: {
      default: null,
      parseHTML: (el: HTMLElement) => {
        const box = el.querySelector(":scope > input[type=checkbox], :scope > label input, :scope > p > input")
        return box ? box.hasAttribute("checked") : null
      },
      renderHTML: ({ checked }: { checked?: boolean | null }) =>
        typeof checked === "boolean" ? { "data-checked": String(checked) } : {},
    },
  }),
})

const CELL = "paragraph"
const cellAttributes = {
  align: {
    default: null,
    parseHTML: (el: HTMLElement) =>
      /^(left|right|center)$/.exec(el.style.textAlign || el.getAttribute("align") || "")?.[0] ?? null,
    renderHTML: ({ align }: { align?: string | null }) => (align ? { style: `text-align: ${align}` } : {}),
  },
  colspan: { default: 1, parseHTML: () => 1, rendered: false },
  rowspan: { default: 1, parseHTML: () => 1, rendered: false },
  colwidth: { default: null, parseHTML: () => null, rendered: false },
}

export type Views = Partial<Record<"listItem" | "orderedList" | "codeBlock" | "sourceBlock", NodeViewRenderer>>

const styled = (name: string) => ({ HTMLAttributes: { class: name } })

function adjusted(one: AnyExtension, views: Views): AnyExtension {
  switch (one.name) {
    case "link":
      return (one as Mark).extend({
        addAttributes() {
          return { ...this.parent?.(), title: { default: null }, auto: hidden("bare") }
        },
      })
    case "code":
      return (one as Mark).extend({ excludes: "code" })
    case "codeBlock":
      return (one as Node).extend({
        addAttributes() {
          return { ...this.parent?.(), meta: hidden() }
        },
        ...seen(views.codeBlock),
      })
    case "orderedList":
      return (one as Node).extend(seen(views.orderedList))
    case "hardBreak":
      return (one as Node).extend({ marks: "_", addAttributes: () => ({ spaces: hidden(false) }) })
    default:
      return one
  }
}

const seen = (view: NodeViewRenderer | undefined) => (view ? { addNodeView: () => view } : {})

export function schemaExtensions(views: Views = {}): Extensions {
  const kit = StarterKit.configure({
    listItem: false,
    underline: false,
    paragraph: styled(look.RICH_P),
    heading: styled(look.RICH_H),
    blockquote: styled(look.RICH_QUOTE),
    bulletList: styled(look.RICH_LIST),
    orderedList: styled(look.RICH_LIST),
    horizontalRule: styled(look.RICH_RULE),
    code: styled(MD_CODE),
    codeBlock: { enableTabIndentation: true, tabSize: 2 },
    link: {
      openOnClick: false,
      autolink: true,
      shouldAutoLink: (url) => /^(?:https?:\/\/|www\.|mailto:|[^\s/@]+@)/i.test(url),
      linkOnPaste: true,
      defaultProtocol: "https",
      isAllowedUri: (url) => safeHref(url) !== null,
      HTMLAttributes: {
        rel: "noopener noreferrer",
        target: null,
        class: MD_LINK,
        "data-align-skip": "a link starts where the words before it end",
      },
    },
    dropcursor: { color: "var(--focus)", width: 2 },
  }).extend({
    addExtensions() {
      return (this.parent?.() ?? []).map((one) => adjusted(one, views))
    },
  })
  return [
    kit,
    Item.extend(seen(views.listItem)),
    SoftBreak,
    Chip,
    Picture,
    SourceBlock.extend(seen(views.sourceBlock)),
    Table.extend({
      renderHTML: ({ HTMLAttributes }) => [
        "div",
        { class: look.RICH_TABLE_BOX },
        ["table", mergeAttributes(HTMLAttributes), ["tbody", 0]],
      ],
    }).configure({ resizable: false, ...styled(look.RICH_TABLE) }),
    TableRow,
    TableHeader.extend({ content: CELL, addAttributes: () => cellAttributes }).configure(styled(look.RICH_CELL)),
    TableCell.extend({ content: CELL, addAttributes: () => cellAttributes }).configure(styled(look.RICH_CELL)),
  ]
}

export const richSchema = (): Schema => getSchema(schemaExtensions())
