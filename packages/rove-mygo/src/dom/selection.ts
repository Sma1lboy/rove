import { hooks } from "./hooks.ts"

const G = globalThis as any

const lengthOf = (node: any): number => (node.nodeType === 3 ? node.str.length : node.childNodes.length)
const indexIn = (node: any): number => {
  let i = 0
  for (let p = node.prev; p; p = p.prev) i++
  return i
}
const rootOf = (node: any): any => {
  let top = node
  while (top.parentNode) top = top.parentNode
  return top
}

function compare(a: any, ao: number, b: any, bo: number): number {
  if (a === b) return Math.sign(ao - bo)
  if (a.contains(b)) {
    let child = b
    while (child.parentNode !== a) child = child.parentNode
    return indexIn(child) < ao ? 1 : -1
  }
  if (b.contains(a)) return -compare(b, bo, a, ao)
  return a.compareDocumentPosition(b) & 4 ? -1 : 1
}

const PRE = /^pre/
const blockOf = (node: any): any => {
  let el = node.parentElement
  while (el?.parentElement && !/^(?!inline|contents)./.test(hooks.computed(el).display ?? "")) el = el.parentElement
  return el
}
const unselectable = (node: any): boolean => {
  const style = hooks.computed(node.parentElement)
  return style["user-select"] === "none" || style.display === "none"
}

export class Range {
  startContainer: any
  startOffset = 0
  endContainer: any
  endOffset = 0
  constructor(node: any = G.document) {
    this.startContainer = this.endContainer = node
  }
  get collapsed() {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset
  }
  get commonAncestorContainer(): any {
    let node = this.startContainer
    while (node && !node.contains(this.endContainer)) node = node.parentNode
    return node
  }
  setStart(node: any, offset: number) {
    this.startContainer = node
    this.startOffset = offset
    if (compare(node, offset, this.endContainer, this.endOffset) > 0 || rootOf(node) !== rootOf(this.endContainer))
      this.setEnd(node, offset)
  }
  setEnd(node: any, offset: number) {
    this.endContainer = node
    this.endOffset = offset
    if (
      compare(this.startContainer, this.startOffset, node, offset) > 0 ||
      rootOf(node) !== rootOf(this.startContainer)
    )
      this.setStart(node, offset)
  }
  setStartBefore(node: any) {
    this.setStart(node.parentNode, indexIn(node))
  }
  setStartAfter(node: any) {
    this.setStart(node.parentNode, indexIn(node) + 1)
  }
  setEndBefore(node: any) {
    this.setEnd(node.parentNode, indexIn(node))
  }
  setEndAfter(node: any) {
    this.setEnd(node.parentNode, indexIn(node) + 1)
  }
  selectNode(node: any) {
    this.setStartBefore(node)
    this.setEndAfter(node)
  }
  selectNodeContents(node: any) {
    this.startContainer = this.endContainer = node
    this.startOffset = 0
    this.endOffset = lengthOf(node)
  }
  collapse(toStart = false) {
    if (toStart) [this.endContainer, this.endOffset] = [this.startContainer, this.startOffset]
    else [this.startContainer, this.startOffset] = [this.endContainer, this.endOffset]
  }
  cloneRange(): Range {
    return Object.assign(new Range(), this)
  }
  comparePoint(node: any, offset: number): number {
    if (compare(node, offset, this.startContainer, this.startOffset) < 0) return -1
    return compare(node, offset, this.endContainer, this.endOffset) > 0 ? 1 : 0
  }
  intersectsNode(node: any): boolean {
    const at = indexIn(node)
    const parent = node.parentNode
    if (!parent) return true
    return (
      compare(parent, at, this.endContainer, this.endOffset) < 0 &&
      compare(parent, at + 1, this.startContainer, this.startOffset) > 0
    )
  }
  textNodes(): any[] {
    const found: any[] = []
    const walk = (node: any) => {
      if (node.nodeType === 3) {
        if (node.parentNode ? this.intersectsNode(node) : true) found.push(node)
      } else for (let c = node.first; c; c = c.next) walk(c)
    }
    const top = this.commonAncestorContainer
    if (top) walk(top)
    return found
  }
  toString(): string {
    return this.textNodes()
      .map((node) =>
        node.str.slice(
          node === this.startContainer ? this.startOffset : 0,
          node === this.endContainer ? this.endOffset : undefined,
        ),
      )
      .join("")
  }
  getClientRects(): any[] {
    return hooks.rangeRects(this)
  }
  getBoundingClientRect(): any {
    const rects = this.getClientRects()
    const left = Math.min(...rects.map((r) => r.left))
    const top = Math.min(...rects.map((r) => r.top))
    const right = Math.max(...rects.map((r) => r.right))
    const bottom = Math.max(...rects.map((r) => r.bottom))
    if (!rects.length) return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }
    return { x: left, y: top, left, top, right, bottom, width: right - left, height: bottom - top }
  }
}

export class DocumentSelection {
  anchorNode: any = null
  anchorOffset = 0
  focusNode: any = null
  focusOffset = 0
  private changing = false
  get rangeCount() {
    return this.anchorNode ? 1 : 0
  }
  get isCollapsed() {
    return this.anchorNode === this.focusNode && this.anchorOffset === this.focusOffset
  }
  get type() {
    return !this.anchorNode ? "None" : this.isCollapsed ? "Caret" : "Range"
  }
  getRangeAt(index: number): Range {
    if (index !== 0 || !this.anchorNode) throw new Error("IndexSizeError")
    const range = new Range(this.anchorNode)
    const forward = compare(this.anchorNode, this.anchorOffset, this.focusNode, this.focusOffset) <= 0
    const from = [this.anchorNode, this.anchorOffset]
    const to = [this.focusNode, this.focusOffset]
    ;[range.startContainer, range.startOffset] = (forward ? from : to) as [any, number]
    ;[range.endContainer, range.endOffset] = (forward ? to : from) as [any, number]
    return range
  }
  setBaseAndExtent(anchor: any, anchorOffset: number, focus: any, focusOffset: number) {
    const same =
      this.anchorNode === anchor &&
      this.anchorOffset === anchorOffset &&
      this.focusNode === focus &&
      this.focusOffset === focusOffset
    if (same) return
    this.anchorNode = anchor
    this.anchorOffset = anchorOffset
    this.focusNode = focus
    this.focusOffset = focusOffset
    this.changed()
  }
  collapse(node: any, offset = 0) {
    this.setBaseAndExtent(node, offset, node, offset)
  }
  extend(node: any, offset = 0) {
    this.setBaseAndExtent(this.anchorNode, this.anchorOffset, node, offset)
  }
  selectAllChildren(node: any) {
    this.setBaseAndExtent(node, 0, node, lengthOf(node))
  }
  addRange(range: Range) {
    if (!this.anchorNode)
      this.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset)
  }
  removeAllRanges() {
    this.setBaseAndExtent(null, 0, null, 0)
  }
  empty() {
    this.removeAllRanges()
  }
  containsNode(node: any, partly = false): boolean {
    if (!this.anchorNode) return false
    const range = this.getRangeAt(0)
    if (partly) return range.intersectsNode(node)
    const at = indexIn(node)
    return range.comparePoint(node.parentNode, at) === 0 && range.comparePoint(node.parentNode, at + 1) === 0
  }
  toString(): string {
    if (!this.anchorNode) return ""
    const range = this.getRangeAt(0)
    let out = ""
    let last: any = null
    for (const node of range.textNodes()) {
      const from = node === range.startContainer ? range.startOffset : 0
      const part = node.str.slice(from, node === range.endContainer ? range.endOffset : undefined)
      const block = blockOf(node)
      if (!part || unselectable(node)) continue
      if (!part.trim() && node.parentNode === block && !PRE.test(hooks.computed(block)["white-space"] ?? "")) continue
      if (last && block !== last) out += last.localName === "p" || block.localName === "p" ? "\n\n" : "\n"
      last = block
      out += part
    }
    return out
  }
  private changed() {
    hooks.selection(this)
    if (this.changing) return
    this.changing = true
    G.queueMicrotask(() => {
      this.changing = false
      G.document.dispatchEvent(new G.Event("selectionchange"))
    })
  }
}
