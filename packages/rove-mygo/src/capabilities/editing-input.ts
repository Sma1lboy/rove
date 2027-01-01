import { domPoint } from "../box/text-map.ts"
import { document } from "../dom/document.ts"
import { Range } from "../dom/selection.ts"
import type { HostEvent } from "../host/events.ts"
import { type Unit, moved } from "./editing-move.ts"
import { type Place, blockOf, childAt, isText, nearText } from "./editing-place.ts"

const G = globalThis as any

interface Composing {
  host: any
  node: any
  from: number
  text: string
}
let composing: Composing | null = null
export const composed = () => composing

export const picked = (): Range | null => {
  const selection = G.getSelection()
  return selection.rangeCount ? selection.getRangeAt(0) : null
}
export const collapse = (node: any, offset: number) => G.getSelection().collapse(node, offset)

const tell = (host: any, type: string, inputType: string, data: string | null, more: any = {}) =>
  host.dispatchEvent(
    new G.InputEvent(type, {
      bubbles: true,
      cancelable: type === "beforeinput",
      data,
      inputType,
      isComposing: !!composing,
      getTargetRanges: () => [],
      ...more,
    }),
  )

const topIn = (block: any, node: any): any => {
  let top = node
  while (top.parentNode !== block) top = top.parentNode
  return top
}

export function deleteRange(range: Range) {
  const { startContainer, startOffset, endContainer, endOffset } = range
  const [from, to] = [blockOf(startContainer), blockOf(endContainer)]
  const common = range.commonAncestorContainer
  const nodes = range.textNodes()
  let start: Place = { node: startContainer, offset: startOffset }
  if (!isText(startContainer) && startContainer === endContainer) {
    for (let n = endOffset - startOffset; n > 0; n--) childAt(startContainer, startOffset)?.remove()
    return collapse(startContainer, startOffset)
  }
  for (const node of nodes) {
    const a = node === startContainer ? startOffset : 0
    const z = node === endContainer ? endOffset : node.str.length
    if (z > a) node.data = node.str.slice(0, a) + node.str.slice(z)
  }
  if (from !== to && !from.contains(to) && !to.contains(from)) {
    const [first, last] = [topIn(common, from), topIn(common, to)]
    while (first.next && first.next !== last) first.next.remove()
    if (!from.textContent) for (const c of [...from.childNodes]) if (c.localName === "br") c.remove()
    while (to.first) from.appendChild(to.first)
    last.remove()
  }
  start = nearText(start)
  collapse(start.node, start.offset)
}

function put(place: Place, text: string): Place {
  const { node, offset } = nearText(place)
  if (isText(node)) {
    node.data = node.str.slice(0, offset) + text + node.str.slice(offset)
    return { node, offset }
  }
  const fresh = document.createTextNode(text)
  const next = childAt(node, offset)
  node.insertBefore(fresh, next)
  if (next?.localName === "br" && !next.next) next.remove()
  return { node: fresh, offset: 0 }
}

function replaces(x: HostEvent) {
  if (x.b === undefined) return
  const [from, to] = [domPoint({ id: x.b, at: x.from }), domPoint({ id: x.b, at: x.to })]
  if (from && to) G.getSelection().setBaseAndExtent(from.node, from.offset, to.node, to.offset)
}

export function insert(host: any, text: string, inputType = "insertText") {
  if (!tell(host, "beforeinput", inputType, text)) return
  let range = picked()
  if (!range) return
  if (!range.collapsed) {
    deleteRange(range)
    range = picked()!
  }
  const { node, offset } = put({ node: range.startContainer, offset: range.startOffset }, text)
  collapse(node, offset + text.length)
  tell(host, "input", inputType, text)
}

export function typeText(host: any, x: HostEvent) {
  if (composing) return finish(x.v)
  replaces(x)
  const [char, more] = [...x.v]
  if (char && !more) {
    const code = char.codePointAt(0)
    const press = { bubbles: true, cancelable: true, key: char, charCode: code, keyCode: code }
    if (!host.dispatchEvent(new G.KeyboardEvent("keypress", press))) return
  }
  insert(host, x.v)
}

const compositionEvent = (host: any, type: string, data: string) =>
  host.dispatchEvent(new G.CompositionEvent(type, { bubbles: true, cancelable: type === "compositionstart", data }))

function placeOfComposition(c: Composing): Place {
  if (c.node.isConnected && c.node.str.slice(c.from, c.from + c.text.length) === c.text)
    return { node: c.node, offset: c.from }
  const range = picked()
  const near = range && nearText({ node: range.endContainer, offset: range.endOffset })
  if (!near) return { node: c.host, offset: 0 }
  const at = isText(near.node) ? near.node.str.lastIndexOf(c.text, near.offset) : -1
  return { node: near.node, offset: at < 0 ? near.offset : at }
}

function show(c: Composing, text: string, caret: number) {
  tell(c.host, "beforeinput", "insertCompositionText", text)
  compositionEvent(c.host, "compositionupdate", text)
  const { node, offset } = placeOfComposition(c)
  if (isText(node) && c.text) {
    node.data = node.str.slice(0, offset) + text + node.str.slice(offset + c.text.length)
    Object.assign(c, { node, from: offset, text })
  } else {
    const at = put({ node, offset }, text)
    Object.assign(c, { node: at.node, from: at.offset, text })
  }
  collapse(c.node, c.from + caret)
  tell(c.host, "input", "insertCompositionText", text)
}

export function compose(host: any, x: HostEvent) {
  if (!x.v) return composing ? finish("") : undefined
  if (!composing) {
    replaces(x)
    host.composing = true
    compositionEvent(host, "compositionstart", "")
    let range = picked()
    if (!range) return
    if (!range.collapsed) {
      deleteRange(range)
      range = picked()!
    }
    const { node, offset } = nearText({ node: range.startContainer, offset: range.startOffset })
    composing = { host, node, from: offset, text: "" }
  }
  show(composing, x.v, x.at)
}

export function finish(text: string | null) {
  const c = composing
  if (!c) return
  if (text !== null && text !== c.text) show(c, text, text.length)
  else if (text !== null) collapse(c.node, c.from + text.length)
  composing = null
  c.host.composing = false
  compositionEvent(c.host, "compositionend", c.text)
}

const KIND: Partial<Record<Unit, string>> = { character: "Content", word: "Word", lineboundary: "SoftLine" }

export function erase(host: any, step: 1 | -1, unit: Unit) {
  const inputType = `delete${KIND[unit]}${step > 0 ? "Forward" : "Backward"}`
  if (!tell(host, "beforeinput", inputType, null)) return
  let range = picked()
  if (!range) return
  if (range.collapsed) {
    const from = { node: range.startContainer, offset: range.startOffset }
    const to = moved(host, from, step, unit)
    const near = nearText(from)
    if (blockOf(to.node) !== blockOf(near.node)) return
    const [a, z] = step > 0 ? [near, to] : [to, near]
    range = new Range(a.node)
    range.setStart(a.node, a.offset)
    range.setEnd(z.node, z.offset)
  }
  if (range.collapsed) return
  deleteRange(range)
  tell(host, "input", inputType, null)
}
