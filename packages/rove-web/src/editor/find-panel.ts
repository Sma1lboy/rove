import { search } from "@codemirror/search"
import type { EditorState, Extension } from "@codemirror/state"
import type { EditorView, ViewUpdate } from "@codemirror/view"
import { type Store, createStore } from "../store.ts"

export interface FindPanel {
  readonly dom: HTMLElement
  readonly view: EditorView
  readonly state: Store<EditorState>
}

export const findPanel = (top: () => boolean, show: (panel: FindPanel | null) => void): Extension =>
  search({
    createPanel(view) {
      const dom = document.createElement("div")
      dom.dataset.sourceFind = ""
      const state = createStore(view.state)
      return {
        dom,
        top: top(),
        mount: () => show({ dom, view, state }),
        update: (update: ViewUpdate) => state.set(update.state),
        destroy: () => show(null),
      }
    },
  })
