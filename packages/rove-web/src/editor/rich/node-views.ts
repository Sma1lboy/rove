import type { NodeViewRenderer } from "@tiptap/core"
import { DOMSerializer, type Node as PmNode } from "@tiptap/pm/model"
import { t } from "../../i18n/index.ts"
import { menu } from "../../ui.ts"
import { writeClipboard } from "../../ui/controls/copy-button.tsx"
import * as look from "../../ui/controls/rich-text.ts"

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag)
  el.className = className
  return el
}

function tick(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
  svg.setAttribute("viewBox", "0 0 16 16")
  svg.setAttribute("class", look.RICH_TICK)
  path.setAttribute("d", look.RICH_TICK_PATH)
  svg.append(path)
  return svg
}

const holdsFocus = (e: Event) => e.preventDefault()

export const itemView: NodeViewRenderer = ({ node, getPos, editor }) => {
  const dom = document.createElement("li")
  const contentDOM = document.createElement("div")
  let box: HTMLButtonElement | undefined
  const checkbox = () => {
    const made = make("button", look.RICH_BOX)
    made.type = "button"
    made.contentEditable = "false"
    made.setAttribute("role", "checkbox")
    made.dataset.alignSkip = "the tick sits inside its box"
    made.addEventListener("mousedown", holdsFocus)
    made.addEventListener("click", () => {
      const pos = getPos()
      const now = pos === undefined ? null : editor.state.doc.nodeAt(pos)
      if (pos === undefined || !now || !editor.isEditable) return
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...now.attrs, checked: !now.attrs.checked }))
    })
    made.append(tick())
    return made
  }
  const draw = (one: PmNode) => {
    const task = typeof one.attrs.checked === "boolean"
    if (task || dom.className) dom.className = task ? look.RICH_TASK : ""
    dom.toggleAttribute("data-task", task)
    if (!task) return box?.remove()
    box ??= checkbox()
    box.disabled = !editor.isEditable
    const done = one.attrs.checked === true
    box.className = `${look.RICH_BOX} ${done ? look.RICH_BOX_DONE : look.RICH_BOX_OPEN}`
    box.setAttribute("aria-checked", String(done))
    box.setAttribute("aria-label", one.firstChild?.textContent || t("rich.tasks"))
    if (!box.parentNode) dom.prepend(box)
  }
  dom.append(contentDOM)
  draw(node)
  return {
    dom,
    contentDOM,
    update: (next) => {
      if (next.type !== node.type) return false
      draw(next)
      return true
    },
    ignoreMutation: (change) => change.type !== "selection" && !contentDOM.contains(change.target),
    stopEvent: (event) => box?.contains(event.target as Node) === true,
  }
}

export const orderedView: NodeViewRenderer = ({ node }) => {
  const dom = DOMSerializer.renderSpec(document, node.type.spec.toDOM?.(node) ?? ["ol", 0]).dom as HTMLElement
  let now = node
  const room = () => {
    const digits = Math.min(4, String(now.childCount).length)
    if (digits < 3) delete dom.dataset.digits
    else dom.dataset.digits = String(digits)
  }
  room()
  return {
    dom,
    contentDOM: dom,
    update: (next) => {
      if (!next.sameMarkup(now)) return false
      now = next
      room()
      return true
    },
  }
}

const LANGUAGES = [
  "bash",
  "css",
  "go",
  "html",
  "java",
  "javascript",
  "json",
  "markdown",
  "mermaid",
  "python",
  "rust",
  "sql",
  "swift",
  "toml",
  "typescript",
  "yaml",
]

export const codeView: NodeViewRenderer = ({ node, getPos, editor }) => {
  const dom = make("div", look.RICH_CODE)
  const head = make("div", look.RICH_CODE_HEAD)
  const language = make("button", look.RICH_CODE_BUTTON)
  const copy = make("button", look.RICH_CODE_BUTTON)
  const pre = make("pre", look.RICH_PRE)
  const contentDOM = make("code", "font-mono")
  let now = node
  head.contentEditable = "false"
  language.type = "button"
  copy.type = "button"
  copy.textContent = t("rich.copy")
  const draw = () => {
    language.textContent = now.attrs.language || t("rich.plainCode")
    language.title = t("rich.language")
    language.disabled = !editor.isEditable
  }
  language.addEventListener("mousedown", holdsFocus)
  copy.addEventListener("mousedown", holdsFocus)
  copy.addEventListener("click", () => {
    void writeClipboard(now.textContent).then((ok) => {
      copy.textContent = t(ok ? "rich.copied" : "rich.copy")
      setTimeout(() => {
        copy.textContent = t("rich.copy")
      }, 1500)
    })
  })
  language.addEventListener("click", () => {
    const box = language.getBoundingClientRect()
    const own = now.attrs.language as string | null
    const names = own && !LANGUAGES.includes(own) ? [own, ...LANGUAGES] : LANGUAGES
    const set = (next: string | null) => () => {
      const pos = getPos()
      if (pos !== undefined)
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...now.attrs, language: next }))
      editor.view.focus()
    }
    menu.set({
      x: box.left,
      y: box.bottom + 4,
      target: language,
      items: [
        { label: t("rich.plainCode"), checked: !own, run: set(null) },
        ...names.map((name) => ({ label: name, checked: own === name, run: set(name) })),
      ],
    })
  })
  pre.append(contentDOM)
  head.append(language, copy)
  dom.append(head, pre)
  draw()
  return {
    dom,
    contentDOM,
    update: (next) => {
      if (next.type !== now.type) return false
      now = next
      draw()
      return true
    },
    ignoreMutation: (change) => change.type !== "selection" && !contentDOM.contains(change.target),
    stopEvent: (event) => head.contains(event.target as Node),
  }
}

const KINDS = ["html", "comment", "frontmatter", "definition", "footnote", "table", "reference", "tex"] as const

export const sourceView: NodeViewRenderer = ({ node }) => {
  const dom = make("div", look.RICH_SOURCE)
  const note = make("div", look.RICH_SOURCE_NOTE)
  const pre = make("pre", look.RICH_SOURCE_TEXT)
  const contentDOM = make("code", "font-mono")
  const kind = KINDS.find((one) => one === node.attrs.kind) ?? "html"
  note.contentEditable = "false"
  note.textContent = t(`rich.source.${kind}`)
  dom.dataset.sourceBlock = kind
  pre.append(contentDOM)
  dom.append(note, pre)
  return {
    dom,
    contentDOM,
    update: (next) => next.type === node.type && next.attrs.kind === node.attrs.kind,
    ignoreMutation: (change) => change.type !== "selection" && !contentDOM.contains(change.target),
  }
}
