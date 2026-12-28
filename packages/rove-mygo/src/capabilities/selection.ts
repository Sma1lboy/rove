import { prepare } from "../box/flush.ts"
import { textRects } from "../box/geometry.ts"
import { type TextPoint, domPoint, textPoint } from "../box/text-map.ts"
import { document } from "../dom/document.ts"
import { hooks } from "../dom/hooks.ts"
import { DocumentSelection, Range } from "../dom/selection.ts"
import { onHostEvent } from "../host/events.ts"
import { htmlOf, plainText } from "./selection-copy.ts"
import { followEdits } from "./selection-edits.ts"
import { drawnPoint } from "./selection-point.ts"

const G = globalThis as any
let fromHost = false
let held = false

function tellHost(selection: DocumentSelection) {
  if (fromHost) return
  prepare()
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
  let ends: (TextPoint | null)[] | null = null
  if (anchorNode) {
    const range = selection.getRangeAt(0)
    const backward = range.startContainer !== anchorNode || range.startOffset !== anchorOffset
    ends = [drawnPoint(anchorNode, anchorOffset, !backward), drawnPoint(focusNode, focusOffset, backward)]
  }
  G.__host("select", ends?.every(Boolean) ? ends.map((p: any) => `${p.id},${p.at}`).join() : "")
}

function rangeRects(range: Range): any[] {
  prepare()
  const parts = range.textNodes().flatMap((node) => {
    const from = textPoint(node, node === range.startContainer ? range.startOffset : 0)
    const to = textPoint(node, node === range.endContainer ? range.endOffset : node.str.length)
    return from && to && to.at > from.at ? [{ id: from.id, from: from.at, to: to.at }] : []
  })
  if (!parts.length) return []
  return textRects(parts).flatMap((flat) => {
    const rects: any[] = []
    for (let i = 0; i < flat.length; i += 4) rects.push(new G.DOMRect(flat[i], flat[i + 1], flat[i + 2], flat[i + 3]))
    return rects
  })
}

function copy(selection: DocumentSelection) {
  if (!selection.anchorNode || selection.isCollapsed) return
  const data = new G.DataTransfer()
  const node = selection.anchorNode
  const event = new G.ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data })
  const allowed = (node.nodeType === 3 ? node.parentElement : node).dispatchEvent(event)
  const range = selection.getRangeAt(0)
  const text = allowed ? plainText(range) : (data.getData("text/plain"))
  const html = allowed ? htmlOf(range) : (data.getData("text/html"))
  if (text || html) G.__host("clipdata", JSON.stringify({ text, html }))
}

export function install() {
  const selection = new DocumentSelection()
  selection.toString = () => (selection.anchorNode ? plainText(selection.getRangeAt(0)) : "")
  G.Range = Range
  G.Selection = DocumentSelection
  G.getSelection = () => selection
  document.createRange = () => new Range()
  document.addEventListener("focusin", (event: any) => {
    if (/^(textarea|input)$/.test(event.target.localName)) selection.removeAllRanges()
  })
  hooks.selection = tellHost
  followEdits(selection, () => held)
  hooks.rangeRects = rangeRects
  onHostEvent("copy", () => copy(selection))
  onHostEvent("selection", (x) => {
    held = x.held
    const [anchor, focus] = [x.a && domPoint(x.a), x.f && domPoint(x.f)]
    fromHost = true
    if (anchor && focus) selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset)
    else selection.removeAllRanges()
    fromHost = false
  })
}
