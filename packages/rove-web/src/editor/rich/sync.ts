import type { Editor } from "@tiptap/core"
import { Fragment, type Node as PmNode, type Slice } from "@tiptap/pm/model"
import { EditorState, Plugin, Selection, type Transaction } from "@tiptap/pm/state"
import { Mapping, ReplaceAroundStep, ReplaceStep, type Step } from "@tiptap/pm/transform"
import { beginning } from "../beginning.ts"
import type { TextDoc } from "../text-doc.ts"
import { plainText } from "./blocks.ts"
import { MarkdownDocument, childrenOf, readAhead } from "./markdown/document.ts"
import type { LongParse } from "./markdown/parse-long.ts"
import { replaceText, sizeOf } from "./patch.ts"
import { beforeUpdate } from "./plugins/offscreen.ts"

interface Local {
  readonly step: Step
  readonly inverted: Step
}

type Mirrored = Mapping & { setMirror(n: number, m: number): void }

const startOf = (step: Step): number => {
  const { from, pos } = step as { from?: number; pos?: number }
  return from ?? pos ?? 0
}

function blockAt(doc: PmNode, pos: number): number | null {
  const $at = doc.resolve(pos)
  return $at.parent.isTextblock ? $at.before() : null
}

function regionOf(base: PmNode, at: number, typed: Mapping): [number, number] {
  return [typed.map(at, 1), typed.map(at + (base.nodeAt(at) as PmNode).nodeSize, -1)]
}

function removed(step: Step, doc: PmNode): string {
  const text = (from: number, to: number) => doc.textBetween(from, to, "", (leaf) => plainText(leaf) || " ")
  if (step instanceof ReplaceStep) return text(step.from, step.to)
  return step instanceof ReplaceAroundStep ? text(step.from, step.gapFrom) + text(step.gapTo, step.to) : ""
}

function within(part: string, whole: string): boolean {
  let at = 0
  for (const letter of whole) if (letter === part[at]) at++
  return at >= part.length
}

const said = (block: PmNode): string => plainText(block).replace(/\s+/g, " ").trim()

function twinOf(now: PmNode, base: PmNode, block: PmNode): number | null {
  const text = said(block)
  if (!text) return null
  const places = (doc: PmNode) => {
    const out: number[] = []
    doc.descendants((node, pos) => {
      if (node.isTextblock && said(node) === text) out.push(pos)
      return !node.isTextblock
    })
    return out
  }
  const found = places(now)
  return found.length >= places(base).length ? (found[0] ?? null) : null
}

function whole(content: Fragment): boolean {
  try {
    content.descendants((node) => node.check())
    return true
  } catch {
    return false
  }
}

function standing({ content }: Slice, doc: PmNode): Fragment {
  const { paragraph, bulletList } = doc.type.schema.nodes
  const { firstChild } = content
  if (firstChild?.isInline) return Fragment.from(paragraph?.create(null, content))
  if (firstChild?.type.name === "listItem") return Fragment.from(bulletList?.create(null, content))
  if (!firstChild || (doc.type.validContent(content) && whole(content))) return content
  const inside: PmNode[] = []
  content.descendants((node) => {
    if (node.isTextblock) inside.push(node)
    return !node.isTextblock
  })
  return Fragment.from(inside)
}

function writtenBy(step: Step, later: Mapping, doc: PmNode): [number, number] | null {
  const around = step instanceof ReplaceAroundStep
  if (!(around || step instanceof ReplaceStep) || step.slice.size === 0) return null
  const from = later.map(step.from, -1)
  const to = later.map(step.from + step.slice.size + (around ? step.gapTo - step.gapFrom : 0), 1)
  if (!doc.textBetween(from, to).trim()) return null
  const [$from, $to] = [doc.resolve(from), doc.resolve(to)]
  return [$from.parent.isTextblock ? $from.before() : $from.pos, $to.parent.isTextblock ? $to.after() : $to.pos]
}

interface Homeless {
  readonly block: PmNode | null
  readonly slice: Slice
  readonly gap: number
}

function rehome(tr: Transaction, base: PmNode, { block, slice }: Homeless, gap: number): void {
  const words = (one: Fragment) => one.textBetween(0, one.size, " ").replace(/\s+/g, " ").trim()
  const text = words(slice.content)
  if (!text) return
  const moved = block && twinOf(tr.doc, base, block)
  if (moved !== null) {
    const end = moved + (tr.doc.nodeAt(moved) as PmNode).nodeSize
    const before = tr.steps.length
    tr.replace(moved, end, slice)
    if (words(tr.doc.slice(moved, tr.mapping.slice(before).map(end)).content).includes(text)) return
  }
  const $gap = tr.doc.resolve(Math.min(gap, tr.doc.content.size))
  tr.insert($gap.depth > 0 ? $gap.after(1) : $gap.pos, standing(slice, tr.doc))
}

const REMOTE = "rich-remote"
const READ_FOR_MS = 12
const SEND_AFTER_MS = 150
const SEND_WITHIN_MS = 300

export class RichSync {
  markdown!: MarkdownDocument
  whole: boolean
  private sent = ""
  private ahead: LongParse | undefined
  private local: Local[] = []
  private waiting = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private firstUnsent: number | null = null
  private readonly plugins: Plugin[]

  constructor(
    private readonly editor: Editor,
    private readonly doc: TextDoc,
    private readonly scroller: () => HTMLElement | null,
    beginningFirst = false,
  ) {
    const own = new Plugin({
      historyPreserveItems: true,
      filterTransaction: (tr) => this.whole || !tr.docChanged,
    })
    this.plugins = [...editor.state.plugins, own]
    const { text } = doc.state.get()
    const first = beginningFirst ? beginning(text) : text
    this.whole = first === text
    this.show(first)
    editor.on("transaction", ({ transaction, appendedTransactions }) => {
      for (const one of [transaction, ...appendedTransactions]) this.record(one)
    })
    editor.view.dom.addEventListener("compositionstart", () => this.sendCommitted())
    editor.view.dom.addEventListener("compositionend", () => setTimeout(() => this.settled(), 60))
  }

  private show(text: string): void {
    this.markdown = new MarkdownDocument(this.editor.schema)
    this.sent = text
    const opened = this.markdown.open(text, this.ahead)
    this.ahead = undefined
    this.put("nodes" in opened ? opened.nodes : [])
  }

  private put(nodes: readonly PmNode[]): void {
    const { schema, view } = this.editor
    const content = nodes.length ? [...nodes] : [schema.nodes.paragraph?.create() as PmNode]
    const start = schema.topNodeType.create(null, content)
    const first = content.findIndex((node) => node.type.name !== "sourceBlock")
    const at = first < 0 ? 0 : sizeOf(content.slice(0, first))
    const selection = Selection.near(start.resolve(at))
    const state = EditorState.create({ doc: start, selection, plugins: this.plugins })
    beforeUpdate(view, state)
    view.updateState(state)
  }

  readOn(): boolean {
    if (this.whole) return true
    this.ahead ??= readAhead(this.doc.state.get().text)
    for (const until = performance.now() + READ_FOR_MS; !this.ahead.done && performance.now() < until; )
      this.ahead.step()
    return this.ahead.done
  }

  finish(inUse = false): void {
    if (this.whole || this.editor.isDestroyed) return
    const box = this.scroller()
    const top = box?.scrollTop ?? 0
    const { doc } = this.editor.state
    const cutList = !inUse && /List$/.test(doc.lastChild?.type.name ?? "")
    if (cutList) this.put(childrenOf(doc).slice(0, -1))
    this.show(this.doc.state.get().text)
    if (box && cutList && top > 0) box.scrollTop = top
    this.whole = true
  }

  private record(tr: Transaction): void {
    if (!tr.docChanged || tr.getMeta(REMOTE)) return
    tr.steps.forEach((step, i) => this.local.push({ step, inverted: step.invert(tr.docs[i] as PmNode) }))
    this.schedule()
  }

  private schedule(): void {
    clearTimeout(this.timer)
    const now = performance.now()
    this.firstUnsent ??= now
    const left = Math.max(0, this.firstUnsent + SEND_WITHIN_MS - now)
    this.timer = setTimeout(() => this.send(), Math.min(SEND_AFTER_MS, left))
  }

  private sendCommitted(): void {
    if (this.doc.state.get().text === this.sent) this.send(true)
  }

  private settled(): void {
    if (this.editor.isDestroyed || this.editor.view.composing) return
    if (this.waiting) this.arrive()
    else if (this.local.length) this.schedule()
  }

  send(force = false): void {
    clearTimeout(this.timer)
    this.firstUnsent = null
    if (!this.whole || this.editor.isDestroyed || this.local.length === 0) return
    if (this.editor.view.composing && !force) return
    if (this.doc.state.get().phase === "gone") this.hold()
    else if (this.doc.state.get().text !== this.sent && !this.arrive(force)) return
    const text = this.markdown.save(this.editor.state.doc)
    this.local = []
    if (text === this.sent) return
    this.sent = text
    this.doc.edit(text)
  }

  private hold(): void {
    const text = this.markdown.save(this.editor.state.doc)
    const disk = { text: this.sent, rev: "" }
    this.local = []
    this.sent = text
    this.doc.undoReload({ text, disk })
  }

  arrive(force = false): boolean {
    if (!this.whole) return true
    const { text, phase } = this.doc.state.get()
    this.waiting = this.editor.view.composing && !force
    if (this.waiting || text === this.sent) return true
    if (phase === "gone" && this.local.length) {
      this.hold()
      return true
    }
    const { state, view } = this.editor
    const { tr } = state
    const { local } = this
    for (let i = local.length - 1; i >= 0; i--) tr.step((local[i] as Local).inverted)
    const base = tr.doc
    const before = this.markdown.open(this.sent)
    this.markdown.graft(base)
    if ("nodes" in before) replaceText(tr, before.nodes)
    const opened = this.markdown.open(text)
    if ("refused" in opened) return false
    replaceText(tr, opened.nodes)
    this.markdown.graft(tr.doc)
    const patch = new Mapping(tr.mapping.maps.slice(local.length))
    const typed = new Mapping(local.map(({ step }) => step.getMap()))
    this.local = []
    const carried: [number, number][] = []
    const homeless: Homeless[] = []
    const patched = tr.steps.length
    local.forEach(({ step }, i) => {
      const back = new Mapping(typed.maps.slice(0, i)).invert()
      const at = blockAt(base, back.map(startOf(step)))
      const now = new Mapping(typed.maps.slice(i + 1)).map(startOf(step))
      const wrote = writtenBy(step, new Mapping(typed.maps.slice(i + 1)), state.doc)
      const inside = carried.find(([from, to]) => now > from && now < to)
      if (inside && (!wrote || wrote[1] <= inside[1])) return
      const gone = at !== null && patch.mapResult(at, 1).deletedAfter
      if (!gone && !inside && this.replay(tr, step, local.length - i, removed(step, tr.docs[local.length - i] ?? base)))
        return
      const own = at === null ? null : regionOf(base, at, typed)
      const start = Math.min(own?.[0] ?? Number.POSITIVE_INFINITY, wrote?.[0] ?? Number.POSITIVE_INFINITY)
      const end = Math.max(own?.[1] ?? 0, wrote?.[1] ?? 0)
      const from = Math.max(start, ...carried.filter((one) => one[0] <= start && one[1] > start).map((one) => one[1]))
      const to = Math.min(end, ...carried.filter((one) => one[0] >= from && one[0] < end).map((one) => one[0]))
      if (from >= to) return
      carried.push([from, to])
      const lost = at === null ? null : base.nodeAt(at)
      const block = homeless.some((one) => one.block === lost) ? null : lost
      homeless.push({ block, slice: state.doc.slice(from, to), gap: patch.map(back.map(startOf(step))) })
    })
    tr.setMeta(REMOTE, true).setMeta("preventAutolink", true)
    tr.setMeta("addToHistory", false).setMeta("rebased", local.length)
    this.sent = text
    this.still(() => {
      view.dispatch(tr)
      const late = this.editor.state.tr.setMeta("preventAutolink", true)
      const since = tr.mapping.slice(patched)
      for (const one of homeless) rehome(late, base, one, late.mapping.map(since.map(one.gap)))
      if (late.docChanged) view.dispatch(late)
    })
    if (this.local.length) this.schedule()
    return true
  }

  private replay(tr: Transaction, step: Step, from: number, gone: string): boolean {
    const later = tr.mapping.slice(from)
    const mapped = step.map(later)
    const before = tr.doc
    if (mapped && within(removed(mapped, before), gone) && !tr.maybeStep(mapped).failed) {
      ;(tr.mapping as Mirrored).setMirror(from - 1, tr.steps.length - 1)
      this.local.push({ step: mapped, inverted: mapped.invert(before) })
      return true
    }
    if (step instanceof ReplaceAroundStep) return !step.slice.content.textBetween(0, step.slice.content.size).trim()
    if (!(step instanceof ReplaceStep) || step.slice.size === 0) return true
    const at = later.map(step.from)
    const saved = new ReplaceStep(at, at, step.slice)
    if (tr.maybeStep(saved).failed) return false
    ;(tr.mapping as Mirrored).setMirror(from - 1, tr.steps.length - 1)
    this.local.push({ step: saved, inverted: saved.invert(before) })
    return true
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
    if (!this.doc.state.get().disk?.readOnly && this.arrive(true)) this.send(true)
    else this.hold()
  }
}

for (const k of ['show', 'put', 'finish', 'send', 'arrive']) {
  const P = RichSync.prototype as any
  const f = P[k]
  P[k] = function (...a: any[]) {
    const t = performance.now()
    try { return f.apply(this, a) } finally { ;(globalThis as any).__note?.("RichSync." + k, t) }
  }
}
