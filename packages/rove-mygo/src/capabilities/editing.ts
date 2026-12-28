import { flush, later, prepare } from "../box/flush.ts"
import { S } from "../box/state.ts"
import { document } from "../dom/document.ts"
import { hooks } from "../dom/hooks.ts"
import { host as tellHost } from "../globals/host.ts"
import { addDefaultAction } from "../host/default-actions.ts"
import { type HostEvent, elementOf, onHostEvent } from "../host/events.ts"
import * as dom from "./editing-dom.ts"
import { compose, deleteRange, erase, finish, insert, picked, typeText } from "./editing-input.ts"
import { type Unit, moved } from "./editing-move.ts"
import * as paint from "./editing-paint.ts"
import { hostOf } from "./editing-place.ts"
import { ConstructedSheet, addRules, readStyles } from "./editing-style.ts"

const G = globalThis as any
const ARROWS: Record<string, [1 | -1, Unit]> = {
  ArrowLeft: [-1, "character"],
  ArrowRight: [1, "character"],
  ArrowUp: [-1, "line"],
  ArrowDown: [1, "line"],
  Home: [-1, "lineboundary"],
  End: [1, "lineboundary"],
}
const WITH_ALT: Partial<Record<Unit, Unit>> = { character: "word", line: "paragraph" }
const WITH_META: Partial<Record<Unit, Unit>> = { character: "lineboundary", line: "documentboundary" }

let lastKey: any = null

function forgetRemoved() {
  const selection = G.getSelection()
  if (selection.anchorNode && !(selection.anchorNode.isConnected && selection.focusNode.isConnected))
    selection.removeAllRanges()
  if (lastKey && !lastKey.target?.isConnected) lastKey = null
  dom.forgetPointer()
}

function move(host: any, event: any): boolean {
  const [step, plain] = ARROWS[event.key]!
  const unit = (event.metaKey ? WITH_META[plain] : event.altKey ? WITH_ALT[plain] : plain) ?? plain
  const selection = G.getSelection()
  const range = picked()
  if (!range) return true
  if (!event.shiftKey && !range.collapsed && unit === "character") {
    step > 0 ? selection.collapse(range.endContainer, range.endOffset) : selection.collapse(range.startContainer, range.startOffset)
    return true
  }
  const { node, offset } = moved(host, { node: selection.focusNode, offset: selection.focusOffset }, step, unit)
  event.shiftKey ? selection.extend(node, offset) : selection.collapse(node, offset)
  return true
}

function keyed(target: any, event: any): boolean | undefined {
  const host = hostOf(target)
  if (!host) return undefined
  if (event.isComposing) return true
  if (ARROWS[event.key] && !event.ctrlKey) return move(host, event)
  if (event.key === "Backspace" || event.key === "Delete") {
    const unit = event.metaKey ? "lineboundary" : event.altKey ? "word" : "character"
    erase(host, event.key === "Delete" ? 1 : -1, unit)
  }
  return true
}

function hand(host: any, type: "copy" | "cut") {
  const range = picked()
  if (!range || range.collapsed) return
  const data = new G.DataTransfer()
  const allowed = host.dispatchEvent(
    new G.ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData: data }),
  )
  const text = allowed ? G.getSelection().toString() : data.getData("text/plain")
  if (text) tellHost("edit-clip", JSON.stringify({ text, html: allowed ? "" : data.getData("text/html") }))
  if (allowed && type === "cut") deleteRange(range)
}

function paste(host: any, x: HostEvent) {
  const data = new G.DataTransfer()
  if (x.v) data.setData("text/plain", x.v)
  if (x.html) data.setData("text/html", x.html)
  const event = new G.ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data })
  if (host.dispatchEvent(event) && x.v) insert(host, x.v, "insertFromPaste")
}

function on(type: string, act: (host: any, x: HostEvent) => void) {
  onHostEvent(type, (x) => {
    const host = elementOf(x)
    if (!host || !hostOf(host)) return
    act(host, x)
    G.queueMicrotask(flush)
  })
}

export function install() {
  dom.install()
  paint.install()
  addRules('[contenteditable="true"] { user-select: contain; } colgroup { display: none; }')
  G.CSSStyleSheet = ConstructedSheet
  ;(document as any).adoptedStyleSheets = []
  const styles = new G.MutationObserver(readStyles)
  styles.observe(document.head, { childList: true })
  G.addEventListener("keydown", (event: any) => void (lastKey = event), { capture: true })
  addDefaultAction("keydown", keyed)
  on("edit-text", (host, x) => {
    const taken = lastKey?.defaultPrevented && lastKey.key.length === 1
    lastKey = null
    if (!taken) typeText(host, x)
  })
  on("edit-compose", (host, x) => {
    lastKey = null
    compose(host, x)
  })
  on("edit-compose-end", () => finish(null))
  on("edit-copy", (host) => hand(host, "copy"))
  on("edit-cut", (host) => hand(host, "cut"))
  on("edit-paste", paste)
  on("edit-blur", (host) => {
    if ((document as any).activeElement === host) hooks.focus(host)
  })
  const { beforeSend } = S
  S.beforeSend = () => {
    forgetRemoved()
    beforeSend?.()
  }
  const { focus, selection } = hooks
  hooks.focus = (el: any) => {
    if (!el || hostOf(el) !== el) return focus(el)
    prepare()
    if (!paint.teach(el)) return
    S.ops.push(["edit-focus", el.bx.id])
    later()
  }
  hooks.selection = (picked: any) => {
    if (hostOf(picked.anchorNode)) return later()
    selection(picked)
    if (picked.anchorNode === null) later()
  }
}
