import type { ChangeEvent, KeyboardEvent } from "react"
import { composing } from "./ime.ts"

export function usePromptField(o: { onChange: (value: string) => void; onEnter?: () => void }) {
  return {
    onChange: (e: ChangeEvent<HTMLTextAreaElement>) => o.onChange(e.target.value),
    onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (!o.onEnter || e.key !== "Enter" || e.shiftKey || composing(e)) return
      e.preventDefault()
      o.onEnter()
    },
  }
}
