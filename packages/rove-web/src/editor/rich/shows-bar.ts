import type { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { isTouch } from "../../keys/key-hints.ts"

export const SELECTION_BAR = "bubbleMenu"

export const hasWords = ({ state: { selection, doc } }: Editor): boolean =>
  selection instanceof TextSelection && doc.textBetween(selection.from, selection.to, " ").trim() !== ""

export const showsBar = (editor: Editor): boolean =>
  !isTouch() && !editor.isDestroyed && editor.isEditable && editor.view.hasFocus() && hasWords(editor)
