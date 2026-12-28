import { query } from "../css/selector-match.ts"
import { El } from "./element.ts"
import { Target } from "./events.ts"
import { Dialog, Field, Form, Img, Media } from "./fields.ts"
import { Comment, Nd, Txt } from "./node.ts"
const G = globalThis as any

export class Doc extends Nd {
  nodeType = 9
  nodeName = "#document"
  active: El | null = null
  documentElement!: El
  head!: El
  body!: El;
  [key: string]: any
  readyState = "complete"
  visibilityState = "visible"
  hidden = false
  cookie = ""
  title = ""
  currentScript = null
  fonts = { ready: Promise.resolve(), load: () => Promise.resolve([]), addEventListener() {}, check: () => true }
  get defaultView() {
    return window
  }
  get activeElement(): any {
    return this.active ?? this.body
  }
  get scrollingElement() {
    return this.documentElement
  }
  createElement(t: string): any {
    t = t.toLowerCase()
    const C =
      t === "textarea" || t === "input" || t === "select"
        ? Field
        : t === "dialog"
          ? Dialog
          : t === "form"
            ? Form
            : t === "video" || t === "audio"
              ? Media
              : t === "img"
                ? Img
                : El
    return new C(t)
  }
  createElementNS(ns: string, t: string): any {
    return ns?.endsWith("xhtml") ? this.createElement(t) : new El(t, ns)
  }
  createTextNode(s: string): any {
    return new Txt(String(s))
  }
  createComment(s: string): any {
    return new Comment(s)
  }
  createDocumentFragment(): any {
    const f = new Nd()
    f.nodeType = 11
    f.nodeName = "#document-fragment"
    return f
  }
  createRange(): any {
    return {
      setStart() {},
      setEnd() {},
      selectNodeContents() {},
      collapse() {},
      getBoundingClientRect: () => new El("i").getBoundingClientRect(),
      getClientRects: () => [],
      cloneRange() {
        return this
      },
    }
  }
  getElementById(id: string) {
    return query(this, `[id="${id}"]`, false)[0] ?? null
  }
  createTreeWalker(root: any, show = 0xffffffff) {
    let at = root
    const next = (node: any) => {
      if (node.first) return node.first
      for (let n = node; n && n !== root; n = n.parentNode) if (n.next) return n.next
      return null
    }
    return {
      root,
      get currentNode() {
        return at
      },
      nextNode() {
        for (let node = next(at); node; node = next(node)) if (show & (1 << (node.nodeType - 1))) return (at = node)
        return null
      },
    }
  }
  getSelection() {
    return window.getSelection()
  }
  hasFocus() {
    return true
  }
  execCommand() {
    return false
  }
  elementFromPoint() {
    return null
  }
  importNode(n: any, d: any) {
    return n.cloneNode(d)
  }
  adoptNode(n: any) {
    return n
  }
}

export const document: Doc = (G.document = new Doc())

export const window: any = G

const winTarget = new Target()

for (const k of ["addEventListener", "removeEventListener", "fire"] as const)
  G[k] = (winTarget as any)[k].bind(winTarget)

G.dispatchEvent = (e: any) => {
  e.target = G
  winTarget.fire(e, 2)
  return !e.defaultPrevented
}

G.parentNode = undefined
;(document as any).oninput = null

document.appendChild((document.documentElement = document.createElement("html")))

if (G.__shell) document.documentElement.setAttribute("data-shell", "mac-inset")

document.documentElement.append(
  (document.head = document.createElement("head")),
  (document.body = document.createElement("body")),
)

const rootEl = document.createElement("div")

rootEl.id = "root"

document.body.append(rootEl)
