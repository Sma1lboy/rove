import { prepare } from "../box/flush.ts"
import { textRects } from "../box/geometry.ts"
import { type TextPoint, domPoint, textPoint } from "../box/text-map.ts"
import { document } from "../dom/document.ts"
import { hooks } from "../dom/hooks.ts"
import { DocumentSelection, Range } from "../dom/selection.ts"
import { onHostEvent } from "../host/events.ts"

const G = globalThis as any
let fromHost = false

function tellHost(selection: DocumentSelection) {
  if (fromHost) return
  prepare()
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
  const ends = anchorNode && [textPoint(anchorNode, anchorOffset), textPoint(focusNode, focusOffset)]
  G.__host("select", ends?.every(Boolean) ? ends.map((p: TextPoint) => `${p.id},${p.at}`).join() : "")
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

export function install() {
  const selection = new DocumentSelection()
  G.Range = Range
  G.Selection = DocumentSelection
  G.getSelection = () => selection
  document.createRange = () => new Range()
  document.addEventListener("focusin", (event: any) => {
    if (/^(textarea|input)$/.test(event.target.localName)) selection.removeAllRanges()
  })
  hooks.selection = tellHost
  hooks.rangeRects = rangeRects
  onHostEvent("selection", (x) => {
    const [anchor, focus] = [x.a && domPoint(x.a), x.f && domPoint(x.f)]
    fromHost = true
    if (anchor && focus) selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset)
    else selection.removeAllRanges()
    fromHost = false
  })
}
