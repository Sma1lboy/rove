import type { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { isTouch } from "../../keys/key-hints.ts"

export const SELECTION_BAR = "bubbleMenu"

export const showsBar = (editor: Editor): boolean => {
  const { selection, doc } = editor.state
  if (isTouch() || !editor.isEditable || !editor.view.hasFocus() || !(selection instanceof TextSelection)) return false
  return doc.textBetween(selection.from, selection.to, " ").trim() !== ""
}
