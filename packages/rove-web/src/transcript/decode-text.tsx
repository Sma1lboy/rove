import { useEffect, useRef, useState } from "react"
import { MarkdownView } from "./markdown-view.tsx"

const FRAME_MS = 32
const HEAD = 24
const CARRY_MS = 15_000

const still = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches
const headOf = (text: string): string => text.replace(/\s+/g, "").slice(0, HEAD)

let last = { head: "", shown: 0, at: 0 }

export const typedStep = (left: number): number => Math.min(12, Math.max(2, Math.ceil(left / 45)))

export function typedFrom(text: string, now = Date.now()): number | null {
  if (last.head === "" || now - last.at > CARRY_MS || headOf(text) !== last.head) return null
  return Math.min(last.shown, text.length)
}

export function noteTyped(text: string, shown: number, now = Date.now()): void {
  last = { head: headOf(text), shown, at: now }
}

export function useTyped(text: string, typeFromMountIfTrue = false): string {
  const shown = useRef(typeFromMountIfTrue ? (typedFrom(text) ?? 0) : text.length)
  const latest = useRef(text)
  latest.current = text
  const [, tick] = useState(0)
  if (shown.current > text.length) shown.current = 0
  const behind = shown.current < text.length
  useEffect(() => {
    if (!behind || still()) return
    const timer = window.setInterval(() => {
      const cur = latest.current
      const left = cur.length - shown.current
      if (left <= 0) return window.clearInterval(timer)
      shown.current += Math.min(left, typedStep(left))
      noteTyped(cur, shown.current)
      tick((n) => n + 1)
    }, FRAME_MS)
    return () => window.clearInterval(timer)
  }, [behind])
  return !behind || still() ? text : text.slice(0, shown.current)
}

export function TypedMarkdown({ source, fromStart, cards }: { source: string; fromStart?: boolean; cards?: boolean }) {
  return <MarkdownView rise cards={cards} source={useTyped(source, fromStart)} />
}

export function ReplyMarkdown({ source, typing, cards }: { source: string; typing: boolean; cards: boolean }) {
  return typing ? (
    <TypedMarkdown cards={cards} source={source} fromStart />
  ) : (
    <MarkdownView cards={cards} source={source} />
  )
}
