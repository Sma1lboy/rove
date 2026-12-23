import type { Editor } from "@tiptap/core"
import { useEffect, useRef } from "react"

export function useTextEscape(editor: Editor, layer: "find" | "outline", close: () => void): void {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    const { dom } = editor.view
    const host = layer === "find" ? dom.parentElement : dom.closest("[data-rich-editor]")
    const onKey = (e: Event) => {
      if (!(e instanceof KeyboardEvent) || e.key !== "Escape" || e.isComposing || e.keyCode === 229) return
      if (!(e.target instanceof Node && dom.contains(e.target))) return
      e.preventDefault()
      e.stopPropagation()
      latest.current()
    }
    host?.addEventListener("keydown", onKey)
    return () => host?.removeEventListener("keydown", onKey)
  }, [editor, layer])
}
