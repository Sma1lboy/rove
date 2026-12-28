import { matches } from "../css/selector-match.ts"
import { Attrs, EMPTY, classes } from "./attributes.ts"
import { Ctx } from "./canvas.ts"
import { canFocus, moveFocus, tabIndexOf } from "./focus.ts"
import { hooks } from "./hooks.ts"
import { html } from "./html.ts"
import { styleOf } from "./inline-style.ts"
import { mutated } from "./mutation.ts"
import { Nd } from "./node.ts"
const G = globalThis as any

export class El extends Nd {
  nodeType = 1
  localName: string
  tagName: string
  at = new Attrs()
  classSet = EMPTY;
  [key: string]: any
  inline?: Map<string, string>
  st?: any
  ds?: any
  sx = 0
  sy = 0
  constructor(
    tag: string,
    public namespaceURI = "http://www.w3.org/1999/xhtml",
  ) {
    super()
    this.localName = tag
    this.tagName = this.nodeName = namespaceURI.endsWith("xhtml") ? tag.toUpperCase() : tag
  }
  get attributes(): any {
    const a: any = [...this.at].map(([name, value]) => ({ name, value }))
    return a
  }
  getAttribute(n: string): string | null {
    return n === "style" && this.inline ? this.style.cssText : (this.at.get(n) ?? null)
  }
  hasAttribute(n: string) {
    return this.at.has(n)
  }
  getAttributeNames() {
    return [...this.at.keys()]
  }
  setAttribute(n: string, v: any) {
    const s = String(v)
    if (n === "style") {
      this.style.cssText = s
      return
    }
    if (this.at.get(n) === s) return
    this.at.set(n, s)
    if (n === "class") this.classSet = classes(s)
    hooks.attr(this, n)
    mutated("attributes", this, { attributeName: n })
  }
  setAttributeNS(_: any, n: string, v: any) {
    this.setAttribute(n, v)
  }
  removeAttribute(n: string) {
    if (!this.at.delete(n)) return
    if (n === "class") this.classSet = EMPTY
    hooks.attr(this, n)
    mutated("attributes", this, { attributeName: n })
  }
  toggleAttribute(n: string, on = !this.at.has(n)) {
    on ? this.setAttribute(n, "") : this.removeAttribute(n)
    return on
  }
  get className(): any {
    return this.at.get("class") ?? ""
  }
  set className(v: any) {
    this.setAttribute("class", v)
  }
  get classList(): any {
    const el = this,
      put = (s: Set<string>) => el.setAttribute("class", [...s].join(" "))
    return {
      contains: (c: string) => el.classSet.has(c),
      add: (...c: string[]) => put(new Set([...el.classSet, ...c])),
      remove: (...c: string[]) => {
        if (c.some((x) => el.classSet.has(x))) put(new Set([...el.classSet].filter((x) => !c.includes(x))))
      },
      toggle: (c: string, on = !el.classSet.has(c)) => {
        on ? el.classList.add(c) : el.classList.remove(c)
        return on
      },
      get length() {
        return el.classSet.size
      },
      [Symbol.iterator]: () => el.classSet[Symbol.iterator](),
    }
  }
  get style(): any {
    return (this.st ??= styleOf(this))
  }
  set style(v: any) {
    this.style.cssText = v
  }
  get dataset(): any {
    const el = this,
      n = (k: string) => `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`
    return (this.ds ??= new Proxy(
      {},
      {
        get: (_, k: any) => (typeof k === "string" ? el.at.get(n(k)) : undefined),
        set: (_, k: any, v) => {
          el.setAttribute(n(k), v)
          return true
        },
        has: (_, k: any) => el.at.has(n(k)),
        deleteProperty: (_, k: any) => {
          el.removeAttribute(n(k))
          return true
        },
      },
    ))
  }
  matches(s: string) {
    return matches(this, s)
  }
  closest(s: string): any {
    for (let x: any = this; x?.nodeType === 1; x = x.parentNode) if (matches(x, s)) return x
    return null
  }
  cloneNode(deep = false): any {
    const c = G.document.createElement(this.localName)
    ;(c as any).namespaceURI = this.namespaceURI
    for (const [k, v] of this.at) c.setAttribute(k, v)
    if (this.inline) c.style.cssText = this.style.cssText
    if (deep) for (let x = this.first; x; x = x.next) c.appendChild(x.cloneNode(true))
    return c
  }
  get innerHTML() {
    return this.childNodes.map((c) => c.outerHTML ?? c.str).join("")
  }
  set innerHTML(v: string) {
    this.textContent = ""
    html(this, String(v))
  }
  get outerHTML(): string {
    return `<${this.localName}${[...this.at].map(([k, v]) => ` ${k}="${v.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`).join("")}>${this.innerHTML}</${this.localName}>`
  }
  insertAdjacentElement(w: string, e: any) {
    w === "beforebegin"
      ? this.before(e)
      : w === "afterbegin"
        ? this.prepend(e)
        : w === "beforeend"
          ? this.append(e)
          : this.after(e)
    return e
  }

  getBoundingClientRect(): any {
    const [x, y, w, h] = hooks.geo(this) as any
    return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON() {} }
  }
  getClientRects() {
    const rect = this.getBoundingClientRect()
    return rect.width || rect.height || rect.x || rect.y ? [rect] : []
  }
  get offsetWidth() {
    return Math.round(hooks.geo(this)[2]!)
  }
  get offsetHeight() {
    return Math.round(hooks.geo(this)[3]!)
  }
  get clientWidth() {
    return Math.round(hooks.geo(this)[4]!)
  }
  get clientHeight() {
    return Math.round(hooks.geo(this)[5]!)
  }
  get scrollWidth() {
    return Math.round(hooks.geo(this)[6]!)
  }
  get scrollHeight() {
    return Math.round(hooks.geo(this)[7]!)
  }
  get offsetTop() {
    return this.getBoundingClientRect().top - (this.offsetParent?.getBoundingClientRect().top ?? 0)
  }
  get offsetLeft() {
    return this.getBoundingClientRect().left - (this.offsetParent?.getBoundingClientRect().left ?? 0)
  }
  get offsetParent(): any {
    if (!this.isConnected) return null
    for (let x: any = this; x?.nodeType === 1; x = x.parentNode) if (hooks.computed(x).display === "none") return null
    return this.parentElement
  }
  get clientTop() {
    return 0
  }
  get clientLeft() {
    return 0
  }
  get scrollTop() {
    hooks.geo(this)
    return this.sy
  }
  set scrollTop(v: number) {
    const g = hooks.geo(this)
    this.sy = Math.max(0, Math.min(+v || 0, g[7]! - g[5]!))
    hooks.scroll(this)
  }
  get scrollLeft() {
    return this.sx
  }
  set scrollLeft(v: number) {
    const g = hooks.geo(this)
    this.sx = Math.max(0, Math.min(+v || 0, g[6]! - g[4]!))
    hooks.scroll(this)
  }
  scrollTo(a: any, b?: any) {
    if (typeof a === "object") {
      if (a.top !== undefined) this.scrollTop = a.top
      if (a.left !== undefined) this.scrollLeft = a.left
    } else {
      this.scrollLeft = a
      this.scrollTop = b
    }
  }
  scrollBy(a: any, b?: any) {
    const o = typeof a === "object" ? a : { left: a, top: b }
    this.scrollTo({ top: this.scrollTop + (o.top ?? 0), left: this.sx + (o.left ?? 0) })
  }
  scrollIntoView(o: any = {}) {
    for (let p = this.parentElement; p; p = p.parentElement) {
      if (p.scrollHeight <= p.clientHeight || !/auto|scroll/.test(hooks.computed(p)["overflow-y"] ?? "")) continue
      const a = this.getBoundingClientRect(),
        b = p.getBoundingClientRect(),
        at = a.top - b.top
      p.scrollTop +=
        o.block === "center"
          ? at - (b.height - a.height) / 2
          : o.block === "end"
            ? at + a.height - b.height
            : o.block === "nearest"
              ? at < 0
                ? at
                : Math.max(0, at + a.height - b.height)
              : at
      return
    }
  }
  get tabIndex() {
    return tabIndexOf(this)
  }
  set tabIndex(v: number) {
    this.setAttribute("tabindex", v)
  }
  get id() {
    return this.at.get("id") ?? ""
  }
  set id(v: string) {
    this.setAttribute("id", v)
  }
  focus(_o?: any) {
    if (G.document.activeElement === this || !canFocus(this)) return
    moveFocus(this)
    hooks.focus(this)
  }
  blur() {
    if (G.document.activeElement === this) {
      moveFocus(null)
      hooks.focus(null)
    }
  }
  click() {
    this.dispatchEvent(new G.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, button: 0 }))
  }
  animate(frames?: any, options?: any): any {
    return hooks.animate(this, frames, options)
  }
  getAnimations(options?: { subtree?: boolean }): any[] {
    return hooks.getAnimations(this, options)
  }
  setPointerCapture() {}
  releasePointerCapture() {}
  hasPointerCapture() {
    return false
  }
  showPopover() {
    this.setAttribute("data-popover-open", "")
  }
  hidePopover() {
    this.removeAttribute("data-popover-open")
  }
  attachShadow(): any {
    return new El("shadow")
  }
  getContext(k: string): any {
    return k === "2d" && this.localName === "canvas" ? (this.ctx ??= new Ctx(this)) : null
  }
  ctx?: Ctx
  get width(): any {
    return this.localName === "canvas" ? +(this.at.get("width") ?? 300) : (this.at.get("width") ?? "")
  }
  set width(v: any) {
    this.setAttribute("width", v)
    this.ctx?.reset()
  }
  get height(): any {
    return this.localName === "canvas" ? +(this.at.get("height") ?? 150) : (this.at.get("height") ?? "")
  }
  set height(v: any) {
    this.setAttribute("height", v)
    this.ctx?.reset()
  }
}

const reflect = (names: string, make: (n: string) => PropertyDescriptor) => {
  for (const n of names.split(" ")) Object.defineProperty(El.prototype, n, { configurable: true, ...make(n) })
}

reflect("title lang dir src href alt type name rel target placeholder htmlFor srcset role", (n) => {
  const a = n === "htmlFor" ? "for" : n
  return {
    get(this: El) {
      return this.at.get(a) ?? ""
    },
    set(this: El, v) {
      this.setAttribute(a, v)
    },
  }
})

reflect("disabled hidden inert open readOnly multiple required autofocus", (n) => {
  const a = n.toLowerCase()
  return {
    get(this: El) {
      return this.at.has(a)
    },
    set(this: El, v) {
      this.toggleAttribute(a, !!v)
    },
  }
})
