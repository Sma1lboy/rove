import type { Editor } from "@tiptap/core"
import type { Node as PmNode } from "@tiptap/pm/model"
import { EditorState, Selection, type Transaction } from "@tiptap/pm/state"
import { Mapping, ReplaceStep, type Step } from "@tiptap/pm/transform"
import type { TextDoc } from "../text-doc.ts"
import { MarkdownDocument } from "./markdown/document.ts"
import { isBlank } from "./markdown/to-ast.ts"
import { replaceText, sizeOf } from "./patch.ts"

interface Local {
  readonly step: Step
  readonly inverted: Step
}

type Mirrored = Mapping & { setMirror(n: number, m: number): void }

const REMOTE = "rich-remote"
const SEND_AFTER_MS = 150

export class RichSync {
  readonly markdown: MarkdownDocument
  private sent: string
  private local: Local[] = []
  private waiting = false
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly editor: Editor,
    private readonly doc: TextDoc,
    private readonly scroller: () => HTMLElement | null,
  ) {
    const { schema } = editor
    this.markdown = new MarkdownDocument(schema)
    this.sent = doc.state.get().text
    const opened = this.markdown.open(this.sent)
    const nodes = "nodes" in opened ? opened.nodes : []
    const content = nodes.length ? [...nodes] : [schema.nodes.paragraph?.create() as PmNode]
    const start = schema.topNodeType.create(null, content)
    const first = content.findIndex((node) => node.type.name !== "sourceBlock")
    const at = first < 0 ? 0 : sizeOf(content.slice(0, first))
    const selection = Selection.near(start.resolve(at))
    const state = EditorState.create({ doc: start, selection, plugins: editor.state.plugins })
    editor.view.updateState(state)
    editor.on("transaction", ({ transaction, appendedTransactions }) => {
      for (const one of [transaction, ...appendedTransactions]) this.record(one)
    })
    editor.view.dom.addEventListener("compositionend", () => setTimeout(() => this.settled(), 60))
  }

  private record(tr: Transaction): void {
    if (!tr.docChanged || tr.getMeta(REMOTE)) return
    tr.steps.forEach((step, i) => this.local.push({ step, inverted: step.invert(tr.docs[i] as PmNode) }))
    this.schedule()
  }

  private schedule(): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.send(), SEND_AFTER_MS)
  }

  private settled(): void {
    if (this.editor.isDestroyed || this.editor.view.composing) return
    if (this.waiting) this.arrive()
    else if (this.local.length) this.schedule()
  }

  send(force = false): void {
    clearTimeout(this.timer)
    if (this.editor.isDestroyed || this.local.length === 0 || (this.editor.view.composing && !force)) return
    if (this.doc.state.get().text !== this.sent) return void this.arrive(force)
    const text = this.markdown.save(this.editor.state.doc)
    this.local = []
    if (text === this.sent) return
    this.sent = text
    this.doc.edit(text)
  }

  arrive(force = false): boolean {
    const { text } = this.doc.state.get()
    this.waiting = this.editor.view.composing && !force
    if (this.waiting || text === this.sent) return true
    const { state, view } = this.editor
    const { tr } = state
    const { local } = this
    for (let i = local.length - 1; i >= 0; i--) tr.step((local[i] as Local).inverted)
    this.markdown.open(this.sent)
    this.markdown.graft(tr.doc)
    const opened = this.markdown.open(text)
    if ("refused" in opened) return false
    replaceText(tr, opened.nodes)
    this.markdown.graft(tr.doc)
    this.local = []
    const homeless = new Set<PmNode>()
    local.forEach(({ step }, i) => {
      if (this.replay(tr, step, local.length - i)) return
      const later = new Mapping(local.slice(i + 1).map((one) => one.step.getMap()))
      const $typed = state.doc.resolve(later.map((step as ReplaceStep).from))
      const block = $typed.parent.isTextblock ? $typed.parent : $typed.nodeAfter
      if (block && !isBlank(block) && !homeless.has(block))
        this.rescue(tr, step as ReplaceStep, local.length - i, block)
      if (block) homeless.add(block)
    })
    tr.setMeta(REMOTE, true).setMeta("preventAutolink", true)
    tr.setMeta("addToHistory", false).setMeta("rebased", local.length)
    this.sent = text
    this.still(() => view.dispatch(tr))
    if (this.local.length) this.schedule()
    return true
  }

  private replay(tr: Transaction, step: Step, from: number): boolean {
    const later = tr.mapping.slice(from)
    const mapped = step.map(later)
    const before = tr.doc
    if (mapped && !tr.maybeStep(mapped).failed) {
      ;(tr.mapping as Mirrored).setMirror(from - 1, tr.steps.length - 1)
      this.local.push({ step: mapped, inverted: mapped.invert(before) })
      return true
    }
    if (!(step instanceof ReplaceStep) || step.slice.size === 0) return true
    const at = later.map(step.from)
    const saved = new ReplaceStep(at, at, step.slice)
    if (tr.maybeStep(saved).failed) return false
    this.local.push({ step: saved, inverted: saved.invert(before) })
    return true
  }

  private rescue(tr: Transaction, step: ReplaceStep, from: number, block: PmNode): void {
    const before = tr.doc
    const $at = before.resolve(tr.mapping.slice(from).map(step.from))
    tr.insert($at.depth > 0 ? $at.after(1) : $at.pos, block)
    const added = tr.steps[tr.steps.length - 1]
    if (added && tr.doc !== before) this.local.push({ step: added, inverted: added.invert(before) })
  }

  private still(change: () => void): void {
    const box = this.scroller()
    const top = box?.getBoundingClientRect().top ?? 0
    const { children } = this.editor.view.dom
    const blocks = [...children].flatMap((el) => (/^[UO]L$/.test(el.tagName) ? [...el.children] : [el]))
    const seen = blocks.filter((el) => el.getBoundingClientRect().bottom > top && el.getClientRects().length > 0)
    const places = seen.slice(0, 40).map((el) => [el, el.getBoundingClientRect().top] as const)
    change()
    const kept = places.find(([el]) => el.isConnected && el.getClientRects().length > 0)
    if (box && kept) box.scrollTop += kept[0].getBoundingClientRect().top - kept[1]
  }

  stop(): void {
    clearTimeout(this.timer)
    if (this.editor.isDestroyed || this.local.length === 0) return
    if (this.arrive(true)) this.send(true)
    else this.doc.undoReload({ text: this.markdown.save(this.editor.state.doc), disk: { text: this.sent, rev: "" } })
  }
}
