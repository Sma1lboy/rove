import type { Editor } from "@tiptap/core"
import type { Node as PmNode } from "@tiptap/pm/model"
import { type EditorState, TextSelection, type Transaction } from "@tiptap/pm/state"

export const BLOCKS = [
  "text",
  "h1",
  "h2",
  "h3",
  "bullets",
  "numbers",
  "tasks",
  "quote",
  "code",
  "table",
  "rule",
] as const
export type Block = (typeof BLOCKS)[number]

export const BLOCK_WORDS: Readonly<Record<Block, string>> = {
  text: "text paragraph plain 正文 段落",
  h1: "h1 heading title 标题 一级",
  h2: "h2 heading 标题 二级",
  h3: "h3 heading 标题 三级",
  bullets: "bullets list unordered 列表 无序",
  numbers: "numbers ordered list 1. 列表 有序 编号",
  tasks: "tasks todo checklist checkbox 任务 待办 清单",
  quote: "quote blockquote 引用",
  code: "code block fence 代码",
  table: "table grid 表格",
  rule: "rule divider line hr 分隔线 横线",
}

export const plainText = (node: PmNode): string =>
  node.textBetween(0, node.content.size, "\n", (leaf) => {
    if (leaf.type.name === "softBreak" || leaf.type.name === "hardBreak") return "\n"
    if (leaf.type.name === "chip") return String(leaf.attrs.source)
    return leaf.type.name === "picture" ? `![${leaf.attrs.alt}](${leaf.attrs.src})` : ""
  })

function toCode(state: EditorState, tr: Transaction): boolean {
  const { $from, $to } = state.selection
  const range = $from.blockRange($to)
  const type = state.schema.nodes.codeBlock
  if (!range || !type) return false
  const lines: string[] = []
  state.doc.nodesBetween(range.start, range.end, (node) => {
    if (node.isTextblock) lines.push(plainText(node))
    return !node.isTextblock
  })
  const text = lines.join("\n")
  const list = /List$/.test(range.parent.type.name)
  const [from, to] = list ? [$from.before(range.depth), $from.after(range.depth)] : [range.start, range.end]
  const whole = list && range.start === from + 1 && range.end === to - 1
  if (list && !whole) return false
  const code = type.create(null, text ? state.schema.text(text) : null)
  tr.replaceRangeWith(from, to, code)
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(from + 1 + text.length, tr.doc.content.size)), -1))
  return true
}

function itemsIn(state: EditorState): { node: PmNode; pos: number }[] {
  const { $from, from, to, empty } = state.selection
  const out: { node: PmNode; pos: number }[] = []
  for (let depth = $from.depth; empty && depth > 0; depth--)
    if ($from.node(depth).type.name === "listItem") return [{ node: $from.node(depth), pos: $from.before(depth) }]
  state.doc.nodesBetween(from, to, (node, pos) => {
    const own = node.type.name === "listItem" && node.firstChild
    if (own && from <= pos + 1 + own.nodeSize && to > pos + 1) out.push({ node, pos })
  })
  return out
}

const checkItems = (editor: Editor, checked: boolean | null) =>
  editor.commands.command(({ state, tr }) => {
    for (const { node, pos } of itemsIn(state))
      if ((typeof node.attrs.checked === "boolean") !== (checked !== null))
        tr.setNodeMarkup(tr.mapping.map(pos), undefined, { ...node.attrs, checked })
    return true
  })

const isTask = (editor: Editor): boolean => {
  const items = itemsIn(editor.state)
  return items.length > 0 && items.every(({ node }) => typeof node.attrs.checked === "boolean")
}

export function toggleTasks(editor: Editor): void {
  if (isTask(editor)) return void checkItems(editor, null)
  if (!editor.isActive("listItem")) editor.chain().focus().toggleBulletList().run()
  checkItems(editor, false)
}

function toggleBullets(editor: Editor): void {
  if (editor.isActive("bulletList") && isTask(editor)) checkItems(editor, null)
  else editor.chain().focus().toggleBulletList().run()
}

const listAround = ({ selection: { $from } }: EditorState): string | undefined => {
  for (let depth = $from.depth; depth > 0; depth--)
    if (/List$/.test($from.node(depth).type.name)) return $from.node(depth).type.name
  return undefined
}

export function isBlock(editor: Editor, block: Block): boolean {
  switch (block) {
    case "h1":
    case "h2":
    case "h3":
      return editor.isActive("heading", { level: Number(block[1]) })
    case "tasks":
      return isTask(editor)
    case "bullets":
      return listAround(editor.state) === "bulletList" && !isTask(editor)
    case "numbers":
      return listAround(editor.state) === "orderedList" && !isTask(editor)
    case "quote":
      return editor.isActive("blockquote")
    case "code":
      return editor.isActive("codeBlock")
    case "table":
      return editor.isActive("table")
    case "text":
      return editor.isActive("paragraph")
    default:
      return false
  }
}

export function setBlock(editor: Editor, block: Block): void {
  const chain = editor.chain().focus()
  switch (block) {
    case "text":
      chain.clearNodes().run()
      return
    case "h1":
    case "h2":
    case "h3":
      chain.toggleHeading({ level: Number(block[1]) as 1 | 2 | 3 }).run()
      return
    case "bullets":
      toggleBullets(editor)
      return
    case "numbers":
      chain.toggleOrderedList().run()
      return
    case "tasks":
      toggleTasks(editor)
      return
    case "quote":
      chain.toggleBlockquote().run()
      return
    case "code":
      if (editor.isActive("codeBlock")) chain.setParagraph().run()
      else chain.command(({ state, tr }) => toCode(state, tr)).run()
      return
    case "table":
      chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
      return
    case "rule":
      chain.setHorizontalRule().run()
  }
}

export const canHold = (editor: Editor, block: Block): boolean => {
  if (editor.isActive("table")) return false
  return !editor.isActive("sourceBlock") && (block === "code" || block === "text" || !editor.isActive("codeBlock"))
}

export function deleteAcross(editor: Editor): void {
  const { selection } = editor.state
  if (selection instanceof TextSelection && !selection.$from.sameParent(selection.$to))
    editor.commands.deleteSelection()
}
