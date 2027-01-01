import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import { MarkdownView, RISE_MS } from "./markdown-view.tsx"

const CATCHUP_S = 0.18
const MIN_CPS = 45
const MAX_CPS = 360
const SMOOTH_MS = 65
const MAX_DT_MS = 48
const WORD_MAX = 18
const HEAD = 24
const CARRY_MS = 15_000
const WORD_CHAR = /[A-Za-z0-9_.-]/

const still = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches
const headOf = (text: string): string => text.replace(/\s+/g, "").slice(0, HEAD)

let last = { head: "", shown: 0, at: 0 }

export function nextVelocity(current: number, backlog: number, dtMs: number): number {
  if (backlog <= 0) return 0
  const target = Math.min(MAX_CPS, Math.max(MIN_CPS, backlog / CATCHUP_S))
  const alpha = 1 - Math.exp(-Math.min(MAX_DT_MS, Math.max(0, dtMs)) / SMOOTH_MS)
  return current + (target - current) * alpha
}

export function stepWordAware(text: string, shown: number, budget: number): number {
  const len = text.length
  const backlog = len - shown
  if (backlog <= 0 || budget < 1) return 0
  const target = Math.min(len, shown + Math.floor(budget))
  if (target >= len) return backlog
  const prev = text[target - 1]
  const next = text[target]
  if (prev && next && WORD_CHAR.test(prev) && WORD_CHAR.test(next)) {
    let end = target
    while (end < len && end - shown <= WORD_MAX && WORD_CHAR.test(text[end] ?? "")) end++
    let start = target - 1
    while (start > shown && WORD_CHAR.test(text[start - 1] ?? "")) start--
    if (start > shown) return start - shown
    const wordLen = end - shown
    if (end < len && wordLen <= WORD_MAX) return budget >= wordLen * 0.72 || backlog > 60 ? wordLen : 0
  }
  return target - shown
}

export function typedFrom(text: string, now = Date.now()): number | null {
  if (last.head === "" || now - last.at > CARRY_MS || !headOf(text).startsWith(last.head)) return null
  return Math.min(last.shown, text.length)
}

export function noteTyped(text: string, shown: number, now = Date.now()): void {
  last = { head: headOf(text), shown, at: now }
}

export function useTyped(text: string, typeFromMountIfTrue = false): string {
  const shown = useRef(typedFrom(text) ?? (typeFromMountIfTrue ? 0 : text.length))
  const latest = useRef(text)
  latest.current = text
  const velocity = useRef(0)
  const accum = useRef(0)
  const [, tick] = useState(0)
  if (shown.current > text.length) {
    shown.current = 0
    velocity.current = 0
    accum.current = 0
  }
  const behind = shown.current < text.length
  useEffect(() => {
    if (!behind || still()) return
    let prev = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const dt = Math.min(MAX_DT_MS, Math.max(0, now - prev))
      prev = now
      const cur = latest.current
      const left = cur.length - shown.current
      if (left <= 0) {
        velocity.current = 0
        accum.current = 0
        return
      }
      velocity.current = nextVelocity(velocity.current, left, dt)
      accum.current += (velocity.current * dt) / 1000
      const advance = stepWordAware(cur, shown.current, accum.current)
      if (advance > 0) {
        shown.current += advance
        accum.current = Math.max(0, accum.current - advance)
        noteTyped(cur, shown.current)
        tick((n) => n + 1)
      }
      if (shown.current < cur.length) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [behind])
  return !behind || still() ? text : text.slice(0, shown.current)
}

let fades: number[] = []

function fadeOnce(
  words: Iterable<HTMLElement>,
  since: number[],
  known: WeakSet<HTMLElement>,
  now = performance.now(),
): void {
  let i = 0
  for (const word of words) {
    const began = since[i]
    if (began === undefined) since[i] = now
    else if (!known.has(word)) {
      if (now - began < RISE_MS) word.style.animationDelay = `${began - now}ms`
      else word.style.animation = "none"
    }
    known.add(word)
    i++
  }
}

function useFadeOnce(box: RefObject<HTMLDivElement | null>, text: string): void {
  const carried = useRef<number[]>(undefined)
  carried.current ??= typedFrom(text) === null ? [] : fades
  const since = carried.current
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const known = new WeakSet<HTMLElement>()
    const look = () => {
      fades = since
      fadeOnce(el.querySelectorAll<HTMLElement>("[data-rise]"), since, known)
    }
    look()
    const changes = new MutationObserver(look)
    changes.observe(el, { childList: true, subtree: true })
    return () => changes.disconnect()
  }, [box, since])
}

export function TypedMarkdown({ source, fromStart, cards }: { source: string; fromStart?: boolean; cards?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useFadeOnce(box, source)
  return <MarkdownView rise box={box} cards={cards} source={useTyped(source, fromStart)} />
}

export function ReplyMarkdown({ source, typing, cards }: { source: string; typing: boolean; cards: boolean }) {
  return typing ? (
    <TypedMarkdown cards={cards} source={source} fromStart />
  ) : (
    <MarkdownView cards={cards} source={source} />
  )
}
