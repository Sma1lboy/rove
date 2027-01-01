import type { DocumentSelection } from "../dom/selection.ts"
import { hooks } from "../dom/hooks.ts"

const G = globalThis as any

/**
 * Moves the selection's ends as a browser does when the page changes under it: out of a removed
 * node to where it stood, and to the start of a rewritten text, as a streamed reply's last words
 * are written. Not while dragging: telling the app would end the drag.
 */
export function followEdits(selection: DocumentSelection, dragging: () => boolean) {
  let queued = false
  const move = (to: (node: any, offset: number) => [any, number]) => {
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
    if (!anchorNode || dragging()) return
    const [a, ao] = to(anchorNode, anchorOffset)
    const [f, fo] = to(focusNode, focusOffset)
    if (a === anchorNode && ao === anchorOffset && f === focusNode && fo === focusOffset) return
    Object.assign(selection, { anchorNode: a, anchorOffset: ao, focusNode: f, focusOffset: fo })
    if (queued) return
    queued = true
    // After the page's batch has been sent, and ahead of its mutation observers.
    G.queueMicrotask(() => {
      queued = false
      ;(selection as any).changed()
    })
  }
  const drawText = hooks.text
  hooks.text = (text) => {
    drawText(text)
    move((node, offset) => [node, node === text ? 0 : offset])
  }
  const removeChild = G.Node.prototype.removeChild
  G.Node.prototype.removeChild = function (child: any) {
    if (child.parentNode === this) {
      let index = -1
      const at = () => {
        if (index < 0) for (let c = child; c; c = c.prev) index++
        return index
      }
      move((node, offset) => {
        if (child.contains(node)) return [this, at()]
        return node === this && offset > at() ? [node, offset - 1] : [node, offset]
      })
    }
    return removeChild.call(this, child)
  }
}
