import type { ChangeEvent, KeyboardEvent } from "react"
import { composing } from "../terminal/composer/ime.ts"
import { insideFence, listNewline } from "./prompt-newline.ts"

export function usePromptField(o: { onChange: (value: string) => void; onEnter?: () => void }) {
  return {
    onChange: (e: ChangeEvent<HTMLTextAreaElement>) => o.onChange(e.target.value),
    onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== "Enter" || composing(e)) return
      const box = e.currentTarget
      if (!e.ctrlKey && !e.metaKey && insideFence(box.value, box.selectionStart)) return
      if (o.onEnter && !e.shiftKey) {
        e.preventDefault()
        if (!e.repeat) o.onEnter()
        return
      }
      const edit = listNewline(box.value, box.selectionStart, box.selectionEnd)
      if (!edit) return
      e.preventDefault()
      box.setRangeText(edit.insert, edit.from, edit.to, "end")
      o.onChange(box.value)
    },
  }
}
