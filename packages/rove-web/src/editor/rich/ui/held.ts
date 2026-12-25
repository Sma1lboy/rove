import type { Editor } from "@tiptap/core"
import { useEffect, useState } from "react"
import { BLOCKS, canHold, isBlock } from "../blocks.ts"
import { hasWords } from "../shows-bar.ts"

export const MARKS = [
  ["bold", "bold", "rich.bold"],
  ["italic", "italic", "rich.italic"],
  ["strike", "strikethrough", "rich.strike"],
  ["code", "code", "rich.inlineCode"],
] as const

export interface Held {
  readonly on: readonly string[]
  readonly off: readonly string[]
  readonly words: boolean
}

export function heldIn(editor: Editor): Held {
  const on = [
    ...BLOCKS.filter((block) => isBlock(editor, block)),
    ...[...MARKS.map(([mark]) => mark), "link"].filter((mark) => editor.isActive(mark)).map((mark) => `mark:${mark}`),
  ]
  const off = BLOCKS.filter((block) => !canHold(editor, block)) as string[]
  if (!editor.can().undo()) off.push("undo")
  if (!editor.can().redo()) off.push("redo")
  if (editor.isActive("codeBlock") || editor.isActive("sourceBlock")) off.push("marks")
  return { on, off, words: hasWords(editor) }
}

export function useHeld(editor: Editor): Held {
  const [held, setHeld] = useState(() => heldIn(editor))
  useEffect(() => {
    const read = () => {
      const next = heldIn(editor)
      setHeld((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next))
    }
    read()
    editor.on("transaction", read)
    return () => void editor.off("transaction", read)
  }, [editor])
  return held
}
