import type { Editor } from "@tiptap/core"
import { scrollToPos } from "../plugins/offscreen.ts"

export interface Heading {
  readonly pos: number
  readonly level: number
  readonly text: string
}

export function headings(editor: Editor): Heading[] {
  const out: Heading[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading" && node.textContent.trim())
      out.push({ pos, level: node.attrs.level, text: node.textContent })
    return !node.isTextblock
  })
  return out
}

export function goToHeading(editor: Editor, { pos }: Heading, focus: boolean): void {
  if (editor.isEditable) editor.commands.setTextSelection(pos + 1)
  if (focus) editor.view.focus()
  scrollToPos(editor.view, pos + 1, "start")
}
