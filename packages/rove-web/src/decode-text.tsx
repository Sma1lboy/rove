import { useEffect, useRef, useState } from "react"
import { MarkdownView } from "./markdown-view.tsx"

const FRAME_MS = 32

const still = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches

export function useTyped(text: string, fromStart = false): string {
  const shown = useRef(fromStart ? 0 : text.length)
  const [, tick] = useState(0)
  if (shown.current > text.length) shown.current = 0
  const behind = shown.current < text.length
  useEffect(() => {
    if (!behind || still()) return
    const timer = window.setInterval(() => {
      const left = text.length - shown.current
      if (left <= 0) return window.clearInterval(timer)
      shown.current += Math.max(1, Math.ceil(left / 14))
      tick((n) => n + 1)
    }, FRAME_MS)
    return () => window.clearInterval(timer)
  }, [behind, text])
  return !behind || still() ? text : text.slice(0, shown.current)
}

export function TypedMarkdown({ source, fromStart }: { source: string; fromStart?: boolean }) {
  return <MarkdownView rise source={useTyped(source, fromStart)} />
}
