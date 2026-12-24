import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react"
import { CHAT_FOLD_STILL } from "../ui/chat/transcript.ts"

const KEY = "rove.web.chatPlace"
const KEPT = 12
const lg = (what: string, el: Element, more: unknown = "") => {
  const h = [...el.querySelectorAll("details[open]")].map((d) => Math.round(d.getBoundingClientRect().height))
  const rows = el.firstElementChild?.clientHeight
  console.log("PLACE", Math.round(performance.now()), what, `top ${Math.round(el.scrollTop)} rows ${rows} folds ${h}`, JSON.stringify(more))
}
const HOLD_MS = 2000
const FOLD = 'details[data-tp-part="tools-fold"]'

export interface Place {
  readonly index: number
  readonly offset: number
  readonly seen: number
  readonly open?: readonly string[]
}

function stored(): [string, Place][] {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "[]")
    return Array.isArray(kept) ? kept : []
  } catch {
    return []
  }
}
const places = new Map<string, Place>(stored())
if (typeof addEventListener === "function")
  addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify([...places].slice(-KEPT)))
    } catch {}
  })

export function firstBelow(count: number, bottomOf: (i: number) => number, top: number): number {
  let lo = 0
  let hi = count
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (bottomOf(mid) > top + 1) hi = mid
    else lo = mid + 1
  }
  return lo
}

function readingRow(rows: HTMLCollection, top: number): Element | null {
  const from = firstBelow(rows.length, (i) => rows[i]?.getBoundingClientRect().bottom ?? 0, top)
  for (let i = from; i < rows.length; i++) if (rows[i]?.hasAttribute("data-index")) return rows[i] ?? null
  return null
}

interface Hold {
  readonly row: Element
  offset: number
  top: number
}

function rebase(el: HTMLElement, hold: Hold): void {
  lg("rebase", el, [hold.offset, hold.top])
  hold.offset = hold.row.getBoundingClientRect().top - el.getBoundingClientRect().top
  hold.top = el.scrollTop
}

function restoreReadingPlace(
  el: HTMLDivElement,
  key: string,
  yields: boolean,
  pinned: RefObject<boolean>,
  seen: RefObject<number>,
  open: RefObject<readonly string[]>,
  held: RefObject<Hold | null>,
): void {
  const place = places.get(key)
  open.current = yields ? [] : (place?.open ?? [])
  const folds = open.current.flatMap((index) => el.querySelector(`[data-index="${index}"] ${FOLD}`) ?? [])
  for (const fold of folds) {
    fold.classList.add(CHAT_FOLD_STILL)
    fold.setAttribute("open", "")
  }
  setTimeout(() => {
    for (const fold of folds) fold.classList.remove(CHAT_FOLD_STILL)
  }, 100)
  const row = place && !yields ? el.querySelector(`[data-index="${place.index}"]`) : null
  if (place && row) {
    pinned.current = false
    seen.current = place.seen
    lg("restore", el, [key, place])
    const align = () => {
      const hold = held.current
      lg("align", el, hold && [hold.offset, hold.top, hold.row.getBoundingClientRect().top - el.getBoundingClientRect().top])
      if (!hold?.row.isConnected) held.current = null
      else if (Math.abs(el.scrollTop - hold.top) > 1) rebase(el, hold)
      else {
        el.scrollTop += hold.row.getBoundingClientRect().top - el.getBoundingClientRect().top - hold.offset
        hold.top = el.scrollTop
      }
      if (!held.current) watch.disconnect()
    }
    const watch = new ResizeObserver(align)
    held.current = { row, offset: place.offset, top: el.scrollTop }
    align()
    if (el.firstElementChild) watch.observe(el.firstElementChild)
    setTimeout(() => {
      held.current = null
      watch.disconnect()
    }, HOLD_MS)
  } else places.delete(key)
}

export function useReadingPlace(
  key: string | null,
  thread: RefObject<HTMLDivElement | null>,
  pinned: RefObject<boolean>,
  newest: number,
  yields: boolean,
): { readonly unread: boolean; readonly note: () => void } {
  const tried = useRef<string | null>(null)
  const seen = useRef(-1)
  const last = useRef(newest)
  last.current = newest
  const frame = useRef(0)
  const open = useRef<readonly string[]>([])
  const held = useRef<Hold | null>(null)
  const [unread, setUnread] = useState(false)

  const save = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    const el = thread.current
    if (!key || tried.current !== key || !el || el.clientHeight === 0) return
    places.delete(key)
    if (pinned.current) return
    const top = el.getBoundingClientRect().top
    const row = el.firstElementChild && readingRow(el.firstElementChild.children, top)
    if (!row) return
    const offset = Math.round(row.getBoundingClientRect().top - top)
    lg("save", el, [key, row.getAttribute("data-index"), offset])
    places.set(key, { index: Number(row.getAttribute("data-index")), offset, seen: seen.current, open: open.current })
  }, [key, thread, pinned])

  const note = useCallback(() => {
    const el = thread.current
    if (held.current && el && Math.abs(el.scrollTop - held.current.top) > 1) rebase(el, held.current)
    if (pinned.current) {
      held.current = null
      seen.current = last.current
      setUnread(false)
    }
    frame.current ||= requestAnimationFrame(save)
  }, [save, thread, pinned])

  useLayoutEffect(() => {
    const el = thread.current
    if (!key || !el || newest < 0) return
    if (tried.current !== key) {
      tried.current = key
      restoreReadingPlace(el, key, yields, pinned, seen, open, held)
    }
    if (pinned.current) seen.current = newest
    setUnread(newest > seen.current)
  }, [key, thread, pinned, newest, yields])

  useLayoutEffect(
    () => () => {
      if (frame.current) save()
    },
    [save],
  )

  useLayoutEffect(() => {
    const el = thread.current
    if (!key || !el) return
    const folded = () => {
      const now = [...el.querySelectorAll(`${FOLD}[open]`)].flatMap(
        (fold) => fold.closest("[data-index]")?.getAttribute("data-index") ?? [],
      )
      open.current = now.slice(-KEPT)
      note()
    }
    el.addEventListener("toggle", folded, true)
    lg("observe", el, key)
    const grown = new ResizeObserver(() => {
      lg("grown", el, frame.current)
      frame.current ||= requestAnimationFrame(save)
    })
    if (el.firstElementChild) grown.observe(el.firstElementChild)
    return () => {
      el.removeEventListener("toggle", folded, true)
      grown.disconnect()
    }
  }, [key, thread, note, save])

  return { unread, note }
}
