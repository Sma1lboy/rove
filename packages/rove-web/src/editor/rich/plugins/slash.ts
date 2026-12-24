import type { Editor } from "@tiptap/core"
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state"

export interface Slash {
  readonly from: number
  readonly to: number
  readonly query: string
}

const key = new PluginKey<Slash | null>("rich-slash")

function typed(state: EditorState): Slash | null {
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type.name !== "paragraph" || $from.node(-1)?.type.spec.tableRole) return null
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\uFFFC")
  const hit = /(?:^|\s)(\/)([^\s/]{0,24})$/.exec(before) ?? /^()、([^\s、]{0,24})$/.exec(before)
  if (!hit) return null
  const query = hit[2] ?? ""
  return { from: $from.pos - query.length - 1, to: $from.pos, query }
}

export interface SlashKeys {
  shown(): boolean
  move(step: 1 | -1): void
  pick(): boolean
}

export function slashPlugin(keys: () => SlashKeys | null): Plugin<Slash | null> {
  return new Plugin<Slash | null>({
    key,
    state: {
      init: () => null,
      apply(tr, value, _, state) {
        if (tr.getMeta(key) === "close") return null
        if (!tr.docChanged && !tr.selectionSet) return value
        const now = typed(state)
        if (!now) return null
        const opened =
          tr.docChanged && now.query === "" && tr.getMeta("addToHistory") !== false && !tr.getMeta("history$")
        return opened || (value && tr.mapping.map(value.from, -1) === now.from) ? now : null
      },
    },
    props: {
      handleKeyDown(view, event) {
        const menu = key.getState(view.state) ? keys() : null
        if (!menu || view.composing || event.isComposing || event.keyCode === 229) return false
        if (event.metaKey || event.ctrlKey || event.altKey) return false
        if (!menu.shown()) {
          if (event.key === "Escape") view.dispatch(view.state.tr.setMeta(key, "close"))
          return false
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          menu.move(event.key === "ArrowDown" ? 1 : -1)
          return true
        }
        if (event.key === "Enter" || event.key === "Tab") return menu.pick()
        if (event.key !== "Escape") return false
        view.dispatch(view.state.tr.setMeta(key, "close"))
        event.stopPropagation()
        return true
      },
    },
  })
}

export const slashIn = (editor: Editor): Slash | null => key.getState(editor.state) ?? null

export function closeSlash(editor: Editor): void {
  if (slashIn(editor)) editor.view.dispatch(editor.state.tr.setMeta(key, "close"))
}
