import type { RefObject, TouchEvent, UIEvent, WheelEvent } from "react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { clock } from "../lib/when.ts"

export function useThreadFollowsGrowth(
  thread: RefObject<HTMLDivElement | null>,
  float: RefObject<HTMLDivElement | null>,
  pinned: RefObject<boolean>,
  shown: boolean,
  lastTop?: RefObject<number>,
  slot?: RefObject<HTMLElement | null>,
  chat?: string,
): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: another chat starts without kept room
  useLayoutEffect(() => {
    const over = float.current
    const list = thread.current
    if (!shown || !list) return
    let statusRoom = 0
    const fit = () => {
      if (over) {
        const status = slot?.current
        if (status) statusRoom = status.offsetHeight + Number.parseFloat(getComputedStyle(status).marginBottom)
        list.style.paddingBottom = `${over.offsetHeight + (status ? 0 : statusRoom)}px`
        over.style.setProperty("--thread-bar", `${list.offsetWidth - list.clientWidth}px`)
        list.style.scrollPaddingBottom = list.style.paddingBottom
      }
      if (pinned.current) {
        list.scrollTop = list.scrollHeight
        if (lastTop) lastTop.current = list.scrollTop
      }
    }
    const watchSizes = new ResizeObserver(fit)
    watchSizes.observe(over ?? list)
    for (const child of list.children) watchSizes.observe(child)
    const watchNewChildren = new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of change.addedNodes) if (node instanceof Element) watchSizes.observe(node)
    })
    watchNewChildren.observe(list, { childList: true })
    list.addEventListener("toggle", fit, true)
    fit()
    return () => {
      watchNewChildren.disconnect()
      watchSizes.disconnect()
      list.removeEventListener("toggle", fit, true)
    }
  }, [shown, thread, float, pinned, lastTop, slot, chat])
}

export function runningToolInView(list: HTMLElement, bottom: number): boolean {
  const top = list.getBoundingClientRect().top
  for (const lead of list.querySelectorAll('[data-tp-part="tool"] [data-row-lead="running"]')) {
    const { top: a, bottom: b } = lead.getBoundingClientRect()
    if ((a + b) / 2 > top && (a + b) / 2 < bottom) return true
  }
  return false
}

export function useToolRowSeen(
  thread: RefObject<HTMLDivElement | null>,
  float: RefObject<HTMLDivElement | null>,
  slot: RefObject<HTMLDivElement | null>,
  onTool: boolean,
  shown: boolean,
  cue = 0,
): boolean {
  const [seen, setSeen] = useState(false)
  const check = useRef(() => {})
  check.current = () => {
    const list = thread.current
    const below =
      slot.current && !slot.current.hidden && slot.current.getClientRects().length > 0
        ? slot.current
        : float.current?.lastElementChild
    setSeen(!!list && !!below && onTool && runningToolInView(list, below.getBoundingClientRect().top))
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: cue triggers re-measurement when entries change
  useLayoutEffect(() => {
    if (!shown || !onTool) {
      setSeen(false)
      return
    }
    check.current()
  }, [shown, onTool, cue])
  useEffect(() => {
    const list = thread.current
    if (!shown || !onTool || !list) return
    let raf = 0
    const run = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        check.current()
      })
    }
    const watch = new ResizeObserver(run)
    for (const el of [list, float.current]) if (el) watch.observe(el)
    list.addEventListener("scroll", run, { passive: true })
    return () => {
      if (raf) cancelAnimationFrame(raf)
      watch.disconnect()
      list.removeEventListener("scroll", run)
    }
  }, [shown, onTool, thread, float])
  return seen
}

export function scrollToEnd(el: HTMLElement | null, lastTop: RefObject<number>): void {
  if (!el) return
  el.scrollTop = el.scrollHeight
  lastTop.current = el.scrollTop
}

const MEANT_MS = 300
const KEYS_UP = new Set(["PageUp", "Home", "ArrowUp", " ", "Tab"])
let keyed = Number.NEGATIVE_INFINITY
let held = false

if (typeof addEventListener === "function") {
  const seen = { capture: true, passive: true }
  const hold = (e: PointerEvent) => {
    held = e.type === "pointerdown" || (held && e.type === "pointermove" && e.buttons > 0)
  }
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const)
    addEventListener(type, hold, seen)
  addEventListener(
    "keydown",
    ({ key, target }: KeyboardEvent) => {
      const typing = target instanceof Element && target.closest("input, textarea, [contenteditable=true]")
      if (KEYS_UP.has(key) && (!typing || key === "Tab")) keyed = performance.now()
    },
    seen,
  )
}

export const meantToScroll = (): boolean => held || performance.now() - keyed < MEANT_MS

export function staysPinned(
  el: HTMLElement,
  pinned: boolean,
  lastTop: number,
  edge: number,
  meant = meantToScroll(),
): boolean {
  const end = el.scrollHeight - el.clientHeight
  const below = end - el.scrollTop
  const movedUp = el.scrollTop < lastTop
  const resized = Math.abs(end - lastTop) > 1
  const jumped = lastTop - el.scrollTop > el.clientHeight / 2
  if (movedUp && below > 0.5 && (meant || !pinned || !resized || jumped)) return false
  return below < edge || pinned
}

export function threadScrollHandlers(o: {
  readonly pinned: RefObject<boolean>
  readonly lastTop: RefObject<number>
  readonly touchY: RefObject<number>
  readonly edge: number
  readonly away: number
  readonly setAway: (away: boolean) => void
  readonly note: () => void
  readonly canOlder: boolean
  readonly older: () => void
}) {
  return {
    onScroll: (e: UIEvent<HTMLDivElement>) => {
      const el = e.currentTarget
      o.pinned.current = staysPinned(el, o.pinned.current, o.lastTop.current, o.edge)
      if (o.pinned.current && el.scrollTop < o.lastTop.current) scrollToEnd(el, o.lastTop)
      o.lastTop.current = el.scrollTop
      o.setAway(el.scrollHeight - el.scrollTop - el.clientHeight > o.away)
      o.note()
      if (el.scrollTop < o.edge && o.canOlder) o.older()
    },
    onWheel: (e: WheelEvent<HTMLDivElement>) => {
      if (e.deltaY < 0 && e.currentTarget.scrollHeight > e.currentTarget.clientHeight) o.pinned.current = false
      if (e.deltaY < 0 && e.currentTarget.scrollTop === 0 && o.canOlder) o.older()
    },
    onTouchStart: (e: TouchEvent<HTMLDivElement>) => {
      o.touchY.current = e.touches[0]?.clientY ?? 0
    },
    onTouchMove: (e: TouchEvent<HTMLDivElement>) => {
      const pull = (e.touches[0]?.clientY ?? 0) - o.touchY.current
      if (pull > 4 && e.currentTarget.scrollHeight > e.currentTarget.clientHeight) o.pinned.current = false
      if (pull > 24 && e.currentTarget.scrollTop === 0 && o.canOlder) o.older()
    },
  }
}

export function dayLabel(at: string, locale: string): string {
  const when = new Date(at)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(when).setHours(0, 0, 0, 0)) / 86_400_000)
  const day =
    days <= 1
      ? new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day")
      : when.toLocaleDateString(locale, { month: "short", day: "numeric" })
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${clock(when)}`
}
