import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { DiffRow } from "./diff.ts"

const DRAW_STEP = 400
const LEAD = DRAW_STEP / 4
const NEAR_TOP_PX = 1200

export interface DrawWindow {
  readonly key: string
  readonly from: number
  readonly to: number
  readonly reach: number | null
}

export const openWindow = (key: string, from: number): DrawWindow => ({ key, from, to: from + DRAW_STEP, reach: null })

export function windowFor(win: DrawWindow, total: number, reach: number): DrawWindow {
  if (total === 0) return win
  if (win.from >= total) return { ...win, from: Math.max(0, total - DRAW_STEP), to: total }
  if (reach < 0 || reach === win.reach) return win
  if (win.reach === null) return { ...win, reach }
  const from = Math.max(0, reach - LEAD)
  const to = reach + LEAD
  const far = to < win.from - DRAW_STEP || from > win.to + DRAW_STEP
  return far
    ? { ...win, reach, from, to: from + DRAW_STEP }
    : { ...win, reach, from: Math.min(win.from, from), to: Math.max(win.to, to) }
}

export function windowGroups(rows: readonly DiffRow[], shown: readonly number[], from: number, to: number): number[][] {
  const groups: number[][] = []
  for (const i of shown.slice(from, to)) {
    const last = groups.at(-1)
    if (!last || rows[i]?.kind === "file") groups.push([i])
    else last.push(i)
  }
  const first = groups[0]
  if (!first || rows[first[0] as number]?.kind === "file") return groups
  for (let at = from - 1; at >= 0; at--) {
    const i = shown[at] as number
    if (rows[i]?.kind !== "file") continue
    first.unshift(i)
    break
  }
  return groups
}

export function useDrawWindow(args: {
  scroller: RefObject<HTMLElement | null>
  shown: readonly number[]
  reach: number
  viewKey: string
  readFrom: (key: string) => number
}) {
  const { scroller, shown, reach, viewKey, readFrom } = args
  const total = shown.length
  const [kept, setKept] = useState(() => openWindow(viewKey, readFrom(viewKey)))
  const end = useRef<HTMLDivElement>(null)
  const hold = useRef<{ readonly el: Element; readonly top: number } | null>(null)
  const win = windowFor(kept.key === viewKey ? kept : openWindow(viewKey, readFrom(viewKey)), total, reach)
  if (win !== kept) setKept(win)

  useEffect(() => {
    const at = end.current
    if (!at || win.to >= total) return
    const seen = new IntersectionObserver(
      (hits) => hits.some((h) => h.isIntersecting) && setKept((w) => ({ ...w, to: w.to + DRAW_STEP })),
      { root: at.parentElement, rootMargin: `${NEAR_TOP_PX}px 0px` },
    )
    seen.observe(at)
    return () => seen.disconnect()
  }, [win.to, total])

  // biome-ignore lint/correctness/useExhaustiveDependencies: rows added above are what moves the held row
  useLayoutEffect(() => {
    const was = hold.current
    hold.current = null
    if (was?.el.isConnected && scroller.current)
      scroller.current.scrollTop += was.el.getBoundingClientRect().top - was.top
  }, [win.from, scroller])

  return {
    from: win.from,
    to: win.to,
    end,
    scrolled(top: number) {
      if (win.from === 0 || top > NEAR_TOP_PX || hold.current) return
      const el = scroller.current?.querySelector(`[data-row="${shown[Math.min(win.to, total) - 1]}"]`)
      if (!el) return
      hold.current = { el, top: el.getBoundingClientRect().top }
      setKept((w) => ({ ...w, from: Math.max(0, w.from - DRAW_STEP) }))
    },
  }
}
