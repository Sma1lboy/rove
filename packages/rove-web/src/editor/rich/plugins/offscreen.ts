import { type EditorState, Plugin } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"

type Range = readonly [from: number, to: number]
interface Size {
  readonly step: number
  readonly own: number
}
interface Anchor {
  readonly el: Element
  readonly top: number
  readonly scrolled: number
}

interface Space {
  readonly margin: string
  readonly number: string
}

const MANY = 200
const SPARE_SCREENS = 1.5
const KEEP_SCREENS = 0.5
const SMALL_GAP = 20
const FIRST = 40
const LETTER_PX = 7.5
const LINE_PX = 21
const BETWEEN_PX = 5
const ROOT = -1

const held = new WeakMap<EditorView, Offscreen>()
let count = 0

const numbered = (): boolean => CSS.supports("counter-set", "list-item 1")

const isLongList = (el: Element | undefined): el is HTMLUListElement | HTMLOListElement =>
  el !== undefined && el.children.length > MANY && (el.tagName === "UL" || (el.tagName === "OL" && numbered()))

export function merged(ranges: readonly Range[], length: number): Range[] {
  const out: [number, number][] = []
  const inside = ranges.map(([from, to]) => [Math.max(0, from), Math.min(length, to)] as [number, number])
  for (const [from, to] of inside.filter(([from, to]) => from < to).sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1]
    if (last && from - last[1] < SMALL_GAP) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  }
  return out
}

const covers = (ranges: readonly Range[], wanted: readonly Range[]): boolean =>
  wanted.every(([from, to]) => ranges.some((one) => one[0] <= from && to <= one[1]))

const sameRanges = (a: readonly Range[], b: readonly Range[]): boolean =>
  a.length === b.length && a.every(([from, to], i) => from === b[i]?.[0] && to === b[i]?.[1])

const styled = (el: Element, name: string, value: string): void => {
  const { style } = el as HTMLElement
  if (value) style.setProperty(name, value, "important")
  else style.removeProperty(name)
  if (!el.getAttribute("style")) el.removeAttribute("style")
}

class Offscreen {
  private readonly sheet = new CSSStyleSheet()
  private rules = ""
  private readonly hidden: Set<Element>
  private readonly spaces: Map<Element, Space>
  private readonly name = `rich-${++count}`
  private readonly sizes = new WeakMap<Element, Size>()
  private shown = new Map<Element, { ranges: Range[]; length: number; at: number }>()
  private anchor: Anchor | null = null
  private stale = false
  private cut = false
  private early: { at: number; ranges: Range[]; length: number }[] = []
  private box: HTMLElement | null = null
  private readonly resized = new ResizeObserver(() => this.fit())
  private readonly scrolled = () => {
    this.anchor = this.findAnchor()
    this.fit()
  }

  constructor(private readonly view: EditorView) {
    const page = view.dom.ownerDocument
    page.adoptedStyleSheets = [...page.adoptedStyleSheets, this.sheet]
    const before = held.get(view)
    this.hidden = before?.hidden ?? new Set()
    this.spaces = before?.spaces ?? new Map()
    this.anchor = before?.anchor ?? null
    this.stale = this.hidden.size + this.spaces.size > 0
    held.set(view, this)
    this.attach()
    this.hideEarly(view.state, true)
    this.update(view)
  }

  destroy(): void {
    const page = this.view.dom.ownerDocument
    page.adoptedStyleSheets = page.adoptedStyleSheets.filter((sheet) => sheet !== this.sheet)
    this.resized.disconnect()
    this.box?.removeEventListener("scroll", this.scrolled)
    this.box?.removeAttribute("data-rich-early")
  }

  prepare(next: EditorState): void {
    this.attach()
    if (next.doc !== this.view.state.doc) this.hideEarly(next)
    const moved = next.doc.childCount !== this.view.state.doc.childCount
    if (moved && this.shown.size && !this.view.hasFocus() && this.selected().length)
      this.view.dom.ownerDocument.getSelection()?.removeAllRanges()
    const inDom = this.pins(next).flatMap(([outer, inner]) => {
      const added = next.doc.childCount - this.view.state.doc.childCount
      return [...new Set([outer, outer - added])].flatMap((at) => {
        const block = this.view.dom.children[at]
        if (!block) return []
        const more = (next.doc.maybeChild(outer)?.childCount ?? 0) - block.children.length
        return [block, block.children[inner], block.children[inner - more]]
      })
    })
    const wanted = inDom.filter((el) => el && this.hidden.has(el)) as Element[]
    if (wanted.length === 0) return
    this.stale = true
    this.quietly(() => {
      for (const el of wanted) this.hide(el, false)
    })
  }

  private quietly(change: () => void): void {
    const { domObserver } = this.view as unknown as { domObserver: { stop(): void; start(): void } }
    domObserver.stop()
    change()
    domObserver.start()
  }

  private hide(el: Element, off: boolean): void {
    if (this.hidden.has(el) === off) return
    if (off) this.hidden.add(el)
    else this.hidden.delete(el)
    styled(el, "display", off ? "none" : "")
  }

  private cover(el: Element, ranges: readonly Range[]): void {
    let at = 0
    ;[...el.children].forEach((child, i) => {
      while (i >= (ranges[at]?.[1] ?? Number.POSITIVE_INFINITY)) at++
      this.hide(child, i < (ranges[at]?.[0] ?? Number.POSITIVE_INFINITY))
    })
  }

  private draw(): void {
    const spaces = new Map([...this.shown].flatMap(([el, { ranges }]) => this.spacesIn(el, ranges)))
    this.quietly(() => {
      for (const el of this.hidden) if (!el.parentElement || !this.shown.has(el.parentElement)) this.hide(el, false)
      for (const [el, { ranges }] of this.shown) this.cover(el, ranges)
      for (const el of new Set([...this.spaces.keys(), ...spaces.keys()])) {
        const [was, now] = [this.spaces.get(el), spaces.get(el)]
        if (was?.margin !== now?.margin) styled(el, "margin-top", now?.margin ?? "")
        if (was?.number !== now?.number) styled(el, "counter-set", now?.number ?? "")
        if (now) this.spaces.set(el, now)
        else this.spaces.delete(el)
      }
    })
  }

  private hideEarly(next: EditorState, opening = false): void {
    this.early = []
    if (!this.box) return
    const pins = this.pins(next)
    const add = (at: number, length: number, inside: readonly number[]) => {
      if (length <= MANY || [...this.shown.values()].some((one) => one.at === at && one.length * 2 > length)) return
      const ends: Range[] = [
        [0, FIRST],
        [length - 1, length],
      ]
      this.early.push({
        at,
        length,
        ranges: merged([...ends, ...inside.map((pin) => [pin - 2, pin + 3] as const)], length),
      })
    }
    add(
      ROOT,
      next.doc.childCount,
      pins.map(([outer]) => outer),
    )
    next.doc.forEach((node, _, i) => {
      if (node.type.name === "bulletList" || (node.type.name === "orderedList" && numbered()))
        add(
          i,
          node.childCount,
          pins.filter(([outer]) => outer === i).map(([, inner]) => inner),
        )
    })
    if (this.early.length && !opening) this.anchor = this.findAnchor()
    if (this.early.length === 0) return
    const first = `:nth-child(n+${FIRST + 1}):not(:last-child){display:none!important}`
    const rules = [`${this.parent(ROOT)}${first}`, `${this.parent(ROOT)}*>${first}`]
    for (const [outer, inner] of pins)
      for (const [at, pin] of [
        [ROOT, outer],
        [outer, inner],
      ] as const)
        if (pin >= FIRST - 2)
          rules.push(`${this.parent(at)}:nth-child(n+${pin - 1}):nth-child(-n+${pin + 3}){display:revert!important}`)
    if (this.rules !== rules.join("")) {
      this.rules = rules.join("")
      this.sheet.replaceSync(this.rules)
    }
    this.box.setAttribute("data-rich-early", "")
    this.stale = true
    this.cut = true
  }

  private attach(): void {
    const box = this.view.dom.parentElement
    if (!box || box === this.box) return
    this.box = box
    box.setAttribute("data-rich-long", this.name)
    box.addEventListener("scroll", this.scrolled, { passive: true })
    this.resized.observe(box)
  }

  update(_: EditorView, was?: EditorState): void {
    this.attach()
    const { dom } = this.view
    for (const one of this.early) {
      const el = one.at === ROOT ? dom : dom.children[one.at]
      if (el?.children.length === one.length) this.shown.set(el, one)
    }
    if (this.early.length) {
      this.quietly(() => {
        for (const [el, one] of this.shown) if (this.early.includes(one)) this.cover(el, one.ranges)
      })
      this.box?.removeAttribute("data-rich-early")
    }
    this.early = []
    const same = [...this.shown].every(([el, { length, at, ranges }]) => {
      if (el.children.length !== length || (el !== dom && dom.children[at] !== el)) return false
      return was?.doc === this.view.state.doc || sameRanges(this.rangesOf(el), ranges)
    })
    const rootKnown = this.shown.has(dom) || dom.children.length <= MANY
    const spaced = [...this.spaces.keys()].every((el) => el.isConnected)
    if (
      !this.stale &&
      same &&
      spaced &&
      rootKnown &&
      this.pinsShown() &&
      (was?.doc === this.view.state.doc || !this.newList())
    )
      return
    this.fit()
  }

  private newList(): boolean {
    const { dom, state } = this.view
    for (let i = 0; i < state.doc.childCount; i++) {
      if (!/List$/.test(state.doc.child(i).type.name) || state.doc.child(i).childCount <= MANY) continue
      const el = dom.children[i]
      if (el && isLongList(el) && !this.shown.has(el)) return true
    }
    return false
  }

  reveal(pos: number): void {
    this.fit(pos)
  }

  private selected(): (readonly [number, number])[] {
    const { dom } = this.view
    const picked = dom.ownerDocument.getSelection()
    return [picked?.anchorNode, picked?.focusNode].flatMap((node) => {
      if (!node || node === dom || !dom.contains(node)) return []
      const path: Node[] = []
      for (let at: Node = node; at !== dom; at = at.parentNode as Node) path.unshift(at)
      const [outer, inner] = path
      const place = (parent: Node | undefined, el: Node | undefined) =>
        parent instanceof Element && el instanceof Element ? [...parent.children].indexOf(el) : 0
      return [[place(dom, outer), place(outer, inner)] as const]
    })
  }

  private parent(at: number): string {
    const root = `[data-rich-long="${this.name}"][data-rich-early]>.ProseMirror>`
    return at === ROOT ? root : `${root}:nth-child(${at + 1})>`
  }

  private pins({ selection, doc }: EditorState, extra?: number): (readonly [number, number])[] {
    const all = [selection.$anchor, selection.$head, ...(extra === undefined ? [] : [doc.resolve(extra)])]
    return all.map(($pos) => [$pos.index(0), $pos.depth > 0 ? $pos.index(1) : 0] as const)
  }

  private pinsShown(): boolean {
    const { dom } = this.view
    return this.pins(this.view.state).every(([outer, inner]) => {
      const list = dom.children[outer]
      const [all, some] = [this.shown.get(dom), list && this.shown.get(list)]
      if (all && !covers(all.ranges, [[Math.min(outer, all.length - 1), Math.min(outer + 1, all.length)]])) return false
      if (!some) return !isLongList(list)
      return covers(some.ranges, [[Math.min(inner, some.length - 1), Math.min(inner + 1, some.length)]])
    })
  }

  private rangesOf(el: Element): Range[] {
    const out: [number, number][] = []
    ;[...el.children].forEach((child, i) => {
      if (this.hidden.has(child)) return
      const last = out[out.length - 1]
      if (last?.[1] === i) last[1]++
      else out.push([i, i + 1])
    })
    return out
  }

  private measure(el: Element): void {
    const { children } = el
    for (const [from, to] of this.rangesOf(el)) {
      let here: DOMRect | undefined = children[from]?.getBoundingClientRect()
      for (let i = from; i < to && here; i++) {
        const next = i + 1 < to ? children[i + 1]?.getBoundingClientRect() : undefined
        const one = children[i] as Element
        const step = next ? next.top - here.top : (this.sizes.get(one)?.step ?? here.height)
        this.sizes.set(one, { step, own: here.height })
        here = next
      }
    }
  }

  private *leaves(): Generator<Element> {
    const { dom } = this.view
    for (const [from, to] of this.rangesOf(dom))
      for (let i = from; i < to; i++) {
        const el = dom.children[i]
        if (!el) continue
        if (!this.shown.has(el)) yield el
        else for (const [a, b] of this.rangesOf(el)) for (let k = a; k < b; k++) yield el.children[k] as Element
      }
  }

  private findAnchor(): Anchor | null {
    if (!this.box) return null
    const { top, bottom } = this.box.getBoundingClientRect()
    for (const el of this.leaves()) {
      const at = el.getBoundingClientRect()
      if (at.height > 0 && at.bottom > top && at.top < bottom)
        return { el, top: at.top - top, scrolled: this.box.scrollTop }
    }
    return null
  }

  private size(el: Element): Size {
    const known = this.sizes.get(el)
    if (known) return known
    const text = el.textContent ?? ""
    const perLine = Math.max(10, Math.min(640, this.view.dom.clientWidth) / LETTER_PX)
    const lines = el.tagName === "DIV" ? text.split("\n").length + 1 : Math.max(1, Math.ceil(text.length / perLine))
    const size = { step: lines * LINE_PX + BETWEEN_PX, own: lines * LINE_PX }
    this.sizes.set(el, size)
    return size
  }

  private before(el: Element): number {
    let sum = 0
    for (let at = el.previousElementSibling; at; at = at.previousElementSibling) sum += this.size(at).step
    return sum
  }

  private within(el: Element, start: number, top: number, bottom: number, pins: readonly number[]): Range[] {
    const { children } = el
    const pick = (above: number, below: number): Range => {
      let [at, from] = [start, -1]
      for (let i = 0; i < children.length; i++) {
        const end = at + this.size(children[i] as Element).step
        if (from < 0 && end > above) from = i
        if (at > below) return [from < 0 ? i : from, i]
        at = end
      }
      return [from < 0 ? children.length : from, children.length]
    }
    const fixed: Range[] = [
      [0, 1],
      [children.length - 1, children.length],
      ...pins.map((pin) => [pin - 2, pin + 3] as const),
    ]
    const screen = bottom - top
    const now = this.shown.get(el)
    const least = merged([...fixed, pick(top - screen * KEEP_SCREENS, bottom + screen * KEEP_SCREENS)], children.length)
    const drawn = now?.ranges.reduce((sum, [from, to]) => sum + to - from, 0) ?? children.length
    if (now?.length === children.length && covers(now.ranges, least) && drawn < children.length / 2 + MANY)
      return now.ranges
    return merged([...fixed, pick(top - screen * SPARE_SCREENS, bottom + screen * SPARE_SCREENS)], children.length)
  }

  private spacesIn(el: Element, ranges: readonly Range[]): [Element, Space][] {
    const first = el instanceof HTMLOListElement ? el.start : null
    return ranges.slice(1).map(([to], i) => {
      const from = ranges[i]?.[1] ?? 0
      let space = -this.size(el.children[from - 1] as Element).own
      for (let k = from - 1; k < to; k++) space += this.size(el.children[k] as Element).step
      const number = first === null ? "" : `list-item ${first + to}`
      return [el.children[to] as Element, { margin: `${Math.max(0, space).toFixed(2)}px`, number }]
    })
  }

  private fit(extra?: number): void {
    const { view, box } = this
    const { dom } = view
    if (!box?.clientHeight || view.composing || !dom.firstElementChild) return
    const lists = [...dom.children].filter(isLongList)
    const drawn = this.shown.size + this.hidden.size + this.spaces.size > 0
    if (dom.children.length <= MANY && lists.length === 0 && !drawn) return
    const before = new Map(this.shown)
    for (const el of [dom, ...lists]) this.measure(el)
    const start = dom.firstElementChild.getBoundingClientRect().top
    const screen = box.getBoundingClientRect()
    const { anchor } = this
    const wanted = anchor?.el.isConnected
      ? screen.top + anchor.top - (this.cut ? 0 : box.scrollTop - anchor.scrolled)
      : null
    this.cut = false
    let shift = 0
    if (anchor && wanted !== null) {
      const list = anchor.el.parentElement
      const inList = list && list !== dom ? this.before(list) : 0
      shift = start + inList + this.before(anchor.el) - wanted
    }
    const [top, bottom] = [screen.top + shift, screen.bottom + shift]
    const pins = [...this.pins(view.state, extra), ...this.selected()]
    const next: typeof this.shown = new Map()
    const set = (el: Element, at: number, from: number, inside: readonly number[]) =>
      next.set(el, { ranges: this.within(el, from, top, bottom, inside), length: el.children.length, at })
    if (dom.children.length > MANY)
      set(
        dom,
        ROOT,
        start,
        pins.map(([outer]) => outer),
      )
    for (const list of lists) {
      const at = [...dom.children].indexOf(list)
      set(
        list,
        at,
        start + this.before(list),
        pins.filter(([outer]) => outer === at).map(([, inner]) => inner),
      )
    }
    this.shown = next
    const kept =
      [...next].every(([el, one]) => {
        const was = before.get(el)
        return was?.ranges === one.ranges && was.at === one.at && sameRanges(this.rangesOf(el), one.ranges)
      }) && before.size === next.size
    if (kept && !this.stale) return
    this.stale = false
    this.draw()
    if (anchor && wanted !== null) {
      const now = anchor.el.getBoundingClientRect()
      if (now.height > 0 && Math.abs(now.top - wanted) >= 1) box.scrollTop += now.top - wanted
    }
    this.anchor = this.findAnchor()
  }
}

export const offscreenPlugin = (): Plugin =>
  new Plugin(
    typeof CSSStyleSheet !== "undefined" && "replaceSync" in CSSStyleSheet.prototype
      ? { view: (view) => new Offscreen(view) }
      : {},
  )

export const beforeUpdate = (view: EditorView, next: EditorState): void => held.get(view)?.prepare(next)

function sideways(view: EditorView, pos: number): void {
  const { left } = view.coordsAtPos(pos)
  const { node } = view.domAtPos(pos)
  const from = node instanceof Element ? node : node.parentElement
  for (let el = from; el && el !== view.dom; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth) continue
    const side = el.getBoundingClientRect().left
    if (left < side || left > side + el.clientWidth * 0.8) el.scrollLeft += left - side - el.clientWidth / 3
  }
}

export function scrollToPos(view: EditorView, pos: number, block: "start" | "center"): void {
  held.get(view)?.reveal(pos)
  const box = view.dom.parentElement
  if (!box) return
  const at = view.coordsAtPos(pos)
  const head = box.getBoundingClientRect().top + (Number.parseFloat(getComputedStyle(box).scrollPaddingTop) || 0)
  const foot = box.getBoundingClientRect().top + box.clientHeight
  if (block === "start") box.scrollTop += at.top - head
  else if (at.top < head || at.bottom > foot) box.scrollTop += (at.top + at.bottom - head - foot) / 2
  sideways(view, pos)
}

for (const k of ['prepare', 'cover', 'draw', 'hideEarly', 'update', 'measure', 'findAnchor', 'fit', 'selected']) {
  const P = Offscreen.prototype as any
  const f = P[k]
  P[k] = function (...a: any[]) {
    const t = performance.now()
    try { return f.apply(this, a) } finally { ;(globalThis as any).__note?.("Offscreen." + k, t) }
  }
}
