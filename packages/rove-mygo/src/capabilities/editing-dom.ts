import { hooks } from "../dom/hooks.ts"
import { html } from "../dom/html.ts"
import { document } from "../dom/document.ts"
import { Range } from "../dom/selection.ts"
import { moveFocus } from "../dom/focus.ts"
import { moved } from "./editing-move.ts"
import { caretRect, editableAttribute, elementFromPoint, hostOf, isEditable, isText, placeFromPoint } from "./editing-place.ts"

const G = globalThis as any
let pointer: { x: number; y: number; el: any } | null = null

export const pointerAt = (event: any) => {
  pointer = { x: event.clientX, y: event.clientY, el: event.target }
}

export function forgetPointer() {
  if (pointer && !pointer.el.isConnected) pointer = null
}

function parsed(text: string): any {
  const page = document.createElement("html")
  const [head, body] = [document.createElement("head"), document.createElement("body")]
  page.append(head, body)
  const inner = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(text)?.[1] ?? text
  html(body, inner.replace(/<!doctype[^>]*>|<\/?(html|head|body)\b[^>]*>/gi, ""))
  return Object.assign(document.createDocumentFragment(), {
    documentElement: page,
    head,
    body,
    styleSheets: [],
    createElement: (tag: string) => document.createElement(tag),
    createElementNS: (space: string, tag: string) => document.createElementNS(space, tag),
    createTextNode: (text: string) => document.createTextNode(text),
    createComment: (text: string) => document.createComment(text),
    createDocumentFragment: () => document.createDocumentFragment(),
    createRange: () => new Range(),
  })
}

const rect = (r: { left: number; top: number; right: number; bottom: number }) =>
  new G.DOMRect(r.left, r.top, r.right - r.left, r.bottom - r.top)

function inlineRects(el: any): any[] | null {
  if (el.bx || !el.C || !/^inline/.test(el.C.display) || !isEditable(el.parentElement ?? el)) return null
  if (el.localName === "br" || !el.textContent) {
    let at = 0
    for (let p = el.prev; p; p = p.prev) at++
    const caret = caretRect({ node: el.parentNode, offset: at })
    return caret ? [rect(caret)] : []
  }
  const range = new Range()
  range.selectNodeContents(el)
  return range.getClientRects()
}

function rememberChildren() {
  const proto = G.HTMLElement.prototype
  const { get } = Object.getOwnPropertyDescriptor(G.Node.prototype, "children")!
  Object.defineProperty(proto, "children", {
    configurable: true,
    get(this: any) {
      return (this.childList ??= get!.call(this))
    },
  })
  const { kids } = hooks
  hooks.kids = (parent: any) => {
    parent.childList = undefined
    kids(parent)
  }
}

export function install() {
  rememberChildren()
  G.DOMParser = class {
    parseFromString(text: string) {
      return parsed(text)
    }
  }
  const doc = document as any
  doc.implementation = { createHTMLDocument: () => parsed("") }
  doc.styleSheets = []
  doc.createEvent = () => new G.Event("")
  doc.elementFromPoint = (x: number, y: number) => {
    if (pointer && pointer.x === x && pointer.y === y && pointer.el.isConnected) return pointer.el
    return elementFromPoint(document.documentElement, x, y)
  }
  doc.elementsFromPoint = (x: number, y: number) => {
    const all: any[] = []
    for (let el = doc.elementFromPoint(x, y); el; el = el.parentElement) all.push(el)
    return all
  }
  doc.caretPositionFromPoint = (x: number, y: number) => {
    const el = doc.elementFromPoint(x, y)
    const place = el && placeFromPoint(hostOf(el) ?? el, x, y)
    return place ? { offsetNode: place.node, offset: place.offset } : null
  }
  const proto = G.HTMLElement.prototype
  Object.defineProperties(proto, {
    contentEditable: {
      configurable: true,
      get(this: any) {
        return editableAttribute(this) ?? "inherit"
      },
      set(this: any, said: string) {
        said === "inherit" ? this.removeAttribute("contenteditable") : this.setAttribute("contenteditable", said)
      },
    },
    isContentEditable: {
      configurable: true,
      get(this: any) {
        return isEditable(this)
      },
    },
  })
  const { focus, getBoundingClientRect, getClientRects } = proto
  proto.focus = function (this: any, options?: any) {
    void options?.preventScroll
    if (hostOf(this) !== this) return focus.call(this, options)
    if (document.activeElement === this || !this.isConnected) return
    moveFocus(this)
    hooks.focus(this)
  }
  proto.getClientRects = function (this: any) {
    return inlineRects(this) ?? getClientRects.call(this)
  }
  proto.getBoundingClientRect = function (this: any) {
    const rects = inlineRects(this)
    if (!rects?.length) return getBoundingClientRect.call(this)
    const [left, top] = [Math.min(...rects.map((r) => r.left)), Math.min(...rects.map((r) => r.top))]
    const [right, bottom] = [Math.max(...rects.map((r) => r.right)), Math.max(...rects.map((r) => r.bottom))]
    return rect({ left, top, right, bottom })
  }
  const lines = hooks.rangeRects
  hooks.rangeRects = (range: Range) => {
    if (!range.collapsed || !isEditable(range.startContainer)) return lines(range)
    if (!isText(range.startContainer)) return []
    const caret = caretRect({ node: range.startContainer, offset: range.startOffset })
    return caret ? [rect(caret)] : []
  }
  Object.assign(Range.prototype, { detach() {} })
  G.scrollBy = () => {}
  G.HTMLOListElement = class {}
  Object.defineProperty(G.HTMLOListElement, Symbol.hasInstance, { value: (x: any) => x?.localName === "ol" })
  G.Window = class {}
  Object.defineProperty(G.Window, Symbol.hasInstance, { value: (x: any) => x === G })
  G.Selection.prototype.modify = function (this: any, how: string, direction: string, unit: string) {
    const host = hostOf(this.focusNode)
    if (!host || unit !== "character") return
    const step = /^(forward|right)$/.test(direction) ? 1 : -1
    const to = moved(host, { node: this.focusNode, offset: this.focusOffset }, step, "character")
    how === "extend" ? this.extend(to.node, to.offset) : this.collapse(to.node, to.offset)
  }
}
