import { type Extension, StateEffect, StateField } from "@codemirror/state"
import { EditorView, type Tooltip, showTooltip } from "@codemirror/view"
import { isTouch } from "../../keys/key-hints.ts"

const settled = StateEffect.define<boolean>()

export function codeBubble(dom: HTMLElement): Extension {
  const shown = (view: EditorView) => {
    dom.onclick = () => view.dispatch({ effects: settled.of(false) })
    return { dom, offset: { x: 0, y: 7 } }
  }
  const field = StateField.define<{ on: boolean; tip: Tooltip | null }>({
    create: () => ({ on: false, tip: null }),
    update(was, tr) {
      const said = tr.effects.find((one) => one.is(settled))
      const moved = tr.selection !== undefined && !tr.isUserEvent("select.pointer")
      const on = said ? said.value : !tr.docChanged && !moved && was.on
      const { main } = tr.state.selection
      const words = !main.empty && tr.state.sliceDoc(main.from, Math.min(main.to, main.from + 2000)).trim() !== ""
      if (!on || !words) return { on, tip: null }
      if (was.tip?.pos === main.from && !tr.docChanged) return { on, tip: was.tip }
      return { on, tip: { pos: main.from, above: true, arrow: false, create: shown } }
    },
    provide: (from) => showTooltip.from(from, ({ tip }) => tip),
  })
  return isTouch()
    ? []
    : [
        field,
        EditorView.domEventHandlers({
          mousedown: (_, view) => {
            view.dispatch({ effects: settled.of(false) })
            const up = () => setTimeout(() => view.dom.isConnected && view.dispatch({ effects: settled.of(true) }))
            window.addEventListener("mouseup", up, { once: true })
            return false
          },
          keyup: (event, view) => {
            if (event.key === "Escape") view.dispatch({ effects: settled.of(false) })
            else if (event.key === "Shift") view.dispatch({ effects: settled.of(true) })
            return false
          },
        }),
      ]
}
