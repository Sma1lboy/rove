import { useEffect, useRef, useState } from "react"
import { MarkdownView } from "./markdown-view.tsx"

const GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*+=<>/"
const WIDE = "░▒▓█"
const TAIL = 8
const FRAME_MS = 32
const WORD = /[\p{L}\p{N}]/u

const pick = (set: string): string => set[Math.floor(Math.random() * set.length)] as string

function scramble(text: string): string {
  let out = ""
  for (const ch of text) out += WORD.test(ch) ? pick((ch.codePointAt(0) ?? 0) > 0x2e7f ? WIDE : GLYPHS) : ch
  return out
}

const still = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches

export function useDecode(text: string): string {
  const shown = useRef(text.length)
  const [, tick] = useState(0)
  if (shown.current > text.length) shown.current = 0
  const behind = shown.current < text.length
  useEffect(() => {
    if (!behind || still()) return
    const timer = window.setInterval(() => {
      const left = text.length - shown.current
      if (left <= 0) return window.clearInterval(timer)
      shown.current += Math.max(1, Math.ceil(left / 10))
      tick((n) => n + 1)
    }, FRAME_MS)
    return () => window.clearInterval(timer)
  }, [behind, text])
  if (!behind || still()) return text
  return text.slice(0, shown.current) + scramble(text.slice(shown.current, shown.current + TAIL))
}

export function DecodingMarkdown({ source }: { source: string }) {
  return <MarkdownView source={useDecode(source)} />
}
