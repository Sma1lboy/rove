import { query } from "../css/selector-match.ts"
import { Target } from "./events.ts"
import { hooks } from "./hooks.ts"
import { mutated } from "./mutation.ts"
const G = globalThis as any

let uid = 0

export class Nd extends Target {
  nid = ++uid
  nodeType = 0
  nodeName = ""
  parentNode: any = null
  first: any = null
  last: any = null
  prev: any = null
  next: any = null
  get ownerDocument(): any {
    return G.document
  }
  get firstChild() {
    return this.first
  }
  get lastChild() {
    return this.last
  }
  get nextSibling() {
    return this.next
  }
  get previousSibling() {
    return this.prev
  }
  get childNodes(): any[] {
    const a = []
    for (let c = this.first; c; c = c.next) a.push(c)
    return a
  }
  get parentElement(): any {
    return this.parentNode?.nodeType === 1 ? this.parentNode : null
  }
  get isConnected(): boolean {
    let x: any = this
    while (x.parentNode) x = x.parentNode
    return x === G.document
  }
  get nextElementSibling() {
    let x = this.next
    while (x && x.nodeType !== 1) x = x.next
    return x
  }
  get previousElementSibling() {
    let x = this.prev
    while (x && x.nodeType !== 1) x = x.prev
    return x
  }
  hasChildNodes() {
    return !!this.first
  }
  getRootNode() {
    let x: any = this
    while (x.parentNode) x = x.parentNode
    return x
  }
  contains(x: any) {
    for (; x; x = x.parentNode) if (x === this) return true
    return false
  }
  compareDocumentPosition(b: any) {
    if (b === this) return 0
    if (this.contains(b)) return 20
    if (b.contains(this)) return 10
    const path = (x: any) => {
      const p = []
      for (; x; x = x.parentNode) p.unshift(x)
      return p
    }
    const p = path(this),
      q = path(b)
    let i = 0
    while (p[i] === q[i]) i++
    if (!i) return 1
    for (let x = p[i]; x; x = x.next) if (x === q[i]) return 4
    return 2
  }
  cut() {
    const p = this.parentNode
    if (!p) return
    if (this.prev) this.prev.next = this.next
    else p.first = this.next
    if (this.next) this.next.prev = this.prev
    else p.last = this.prev
    this.parentNode = this.prev = this.next = null
  }
  insertBefore(c: any, before: any) {
    if (c.nodeType === 11) {
      for (const x of c.childNodes) this.insertBefore(x, before)
      return c
    }
    if (c === before) return c
    if (c.parentNode) {
      const was = c.parentNode
      c.cut()
      if (was !== this) {
        hooks.kids(was)
        hooks.moved(c)
      }
    }
    c.parentNode = this
    c.next = before ?? null
    c.prev = before ? before.prev : this.last
    if (c.prev) c.prev.next = c
    else this.first = c
    if (before) before.prev = c
    else this.last = c
    hooks.kids(this)
    mutated("childList", this, { addedNodes: [c] })
    return c
  }
  appendChild(c: any) {
    return this.insertBefore(c, null)
  }
  removeChild(c: any) {
    if (c.parentNode !== this) throw new Error("removeChild: the node is not a child of this node")
    const act = G.document.activeElement
    c.cut()
    hooks.gone(c)
    hooks.kids(this)
    mutated("childList", this, { removedNodes: [c] })
    if (act !== G.document.body && c.contains(act)) {
      G.document.active = null
      hooks.focus(null)
    }
    return c
  }
  replaceChild(a: any, b: any) {
    this.insertBefore(a, b)
    return this.removeChild(b)
  }
  remove() {
    this.parentNode?.removeChild(this)
  }
  append(...xs: any[]) {
    for (const x of xs) this.appendChild(typeof x === "string" ? new Txt(x) : x)
  }
  prepend(...xs: any[]) {
    const f = this.first
    for (const x of xs) this.insertBefore(typeof x === "string" ? new Txt(x) : x, f)
  }
  before(...xs: any[]) {
    for (const x of xs) this.parentNode?.insertBefore(typeof x === "string" ? new Txt(x) : x, this)
  }
  after(...xs: any[]) {
    const n = this.next
    for (const x of xs) this.parentNode?.insertBefore(typeof x === "string" ? new Txt(x) : x, n)
  }
  replaceWith(...xs: any[]) {
    this.before(...xs)
    this.remove()
  }
  replaceChildren(...xs: any[]) {
    while (this.first) this.removeChild(this.first)
    this.append(...xs)
  }
  get textContent(): any {
    let s = ""
    for (let c = this.first; c; c = c.next) if (c.nodeType !== 8) s += c.textContent
    return s
  }
  set textContent(v: any) {
    while (this.first) this.removeChild(this.first)
    if (v !== "" && v != null) this.appendChild(new Txt(String(v)))
  }
  get nodeValue(): any {
    return null
  }
  set nodeValue(_v: any) {}
  normalize() {}
  get children() {
    return this.childNodes.filter((c) => c.nodeType === 1)
  }
  get firstElementChild() {
    let x = this.first
    while (x && x.nodeType !== 1) x = x.next
    return x
  }
  get lastElementChild() {
    let x = this.last
    while (x && x.nodeType !== 1) x = x.prev
    return x
  }
  get childElementCount() {
    return this.children.length
  }
  querySelector(s: string) {
    return query(this, s, false)[0] ?? null
  }
  querySelectorAll(s: string) {
    return query(this, s, true)
  }
  getElementsByTagName(s: string) {
    return query(this, s, true)
  }
  getElementsByClassName(s: string) {
    return query(this, `.${s}`, true)
  }
}

export class Txt extends Nd {
  nodeType = 3
  nodeName = "#text"
  constructor(public str: string) {
    super()
  }
  get data() {
    return this.str
  }
  set data(v: string) {
    if (v === this.str) return
    this.str = String(v)
    hooks.text(this)
    mutated("characterData", this, {})
  }
  get nodeValue() {
    return this.str
  }
  set nodeValue(v: any) {
    this.data = v
  }
  get textContent() {
    return this.str
  }
  set textContent(v: any) {
    this.data = v
  }
  get length() {
    return this.str.length
  }
  cloneNode() {
    return new Txt(this.str)
  }
}

export class Comment extends Txt {
  nodeType = 8
  nodeName = "#comment"
}
