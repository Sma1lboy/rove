import type { ChangeEvent, KeyboardEvent } from "react"

export function usePromptField(o: { onChange: (value: string) => void; onEnter?: () => void }) {
  return {
    onChange: (e: ChangeEvent<HTMLTextAreaElement>) => o.onChange(e.target.value),
    onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (!o.onEnter || e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return
      e.preventDefault()
      o.onEnter()
    },
  }
}
