import type { ScrollBoxRenderable } from "@opentui/core"
import { useRef } from "react"

export function useScrollBoxControls() {
  const scrollRef = useRef<ScrollBoxRenderable | null>(null)
  const scrollBy = (lines: number): void => {
    const scroll = scrollRef.current
    if (!scroll) return
    scroll.scrollTo({ x: 0, y: Math.max(0, scroll.scrollTop + lines) })
  }
  const scrollToEdge = (edge: "top" | "bottom"): void => {
    const scroll = scrollRef.current
    if (!scroll) return
    scroll.scrollTo({ x: 0, y: edge === "top" ? 0 : Number.MAX_SAFE_INTEGER })
  }
  const scrollBindings = [
    { key: "up", cmd: () => scrollBy(-1) },
    { key: "down", cmd: () => scrollBy(1) },
    { key: "pageup", cmd: () => scrollBy(-(scrollRef.current?.viewport.height ?? 10)) },
    { key: "pagedown", cmd: () => scrollBy(scrollRef.current?.viewport.height ?? 10) },
    { key: "home", cmd: () => scrollToEdge("top") },
    { key: "end", cmd: () => scrollToEdge("bottom") },
  ]
  return { scrollRef, scrollBy, scrollToEdge, scrollBindings }
}
