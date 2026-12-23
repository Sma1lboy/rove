import { type RefObject, useCallback, useLayoutEffect, useState } from "react"
import { flushSync } from "react-dom"

export const MOST_HEIGHT = 12_000_000
const AHEAD = 8

export interface RowWindow {
  readonly from: number
  readonly to: number
  readonly top: number
}

export const drawnHeight = (rows: number, rowHeight: number): number => Math.min(rows * rowHeight, MOST_HEIGHT)

export function rowWindow(scrollTop: number, view: number, rows: number, rowHeight: number): RowWindow {
  const full = rows * rowHeight
  const drawn = drawnHeight(rows, rowHeight)
  const travel = drawn - view
  const at = Math.max(0, Math.min(scrollTop, Math.max(travel, 0)))
  const virtual = full > drawn && travel > 0 ? (at / travel) * (full - view) : at
  const from = Math.max(0, Math.floor(virtual / rowHeight) - AHEAD)
  const to = Math.min(rows, Math.ceil((virtual + view) / rowHeight) + AHEAD)
  return { from, to, top: full > drawn ? at - (virtual - from * rowHeight) : from * rowHeight }
}

export function scrollTopFor(
  row: number,
  scrollTop: number,
  view: number,
  rows: number,
  rowHeight: number,
): number | null {
  const full = rows * rowHeight
  const travel = drawnHeight(rows, rowHeight) - view
  if (travel <= 0) return null
  const scale = (full - view) / travel
  const virtual = scrollTop * scale
  const top = row * rowHeight
  if (top >= virtual && top + rowHeight <= virtual + view) return null
  const near = top < virtual ? top : top + rowHeight - view
  const far = Math.abs(near - virtual) > view
  return Math.max(0, Math.min(travel, (far ? top - view / 3 : near) / scale))
}

export function useRowWindow(scroller: RefObject<HTMLElement | null>, rows: number, rowHeight: number, head = 0) {
  const [win, setWin] = useState<RowWindow>({ from: 0, to: Math.min(rows, 60), top: 0 })
  const [view, setView] = useState({ left: 0, width: 0 })
  const measure = useCallback(() => {
    const el = scroller.current
    if (!el || el.clientHeight === 0) return
    const next = rowWindow(el.scrollTop, el.clientHeight - head, rows, rowHeight)
    setWin((was) => (was.from === next.from && was.to === next.to && was.top === next.top ? was : next))
    const { scrollLeft: left, clientWidth: width } = el
    setView((was) => (was.left === left && was.width === width ? was : { left, width }))
  }, [scroller, rows, rowHeight, head])
  useLayoutEffect(() => {
    measure()
    const el = scroller.current
    if (!el) return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [measure, scroller])
  const scrolled = useCallback(() => flushSync(measure), [measure])
  const reveal = useCallback(
    (row: number) => {
      const el = scroller.current
      if (!el) return
      const top = scrollTopFor(row, el.scrollTop, el.clientHeight - head, rows, rowHeight)
      if (top !== null) el.scrollTop = top
    },
    [scroller, rows, rowHeight, head],
  )
  return { ...win, ...view, height: drawnHeight(rows, rowHeight), scrolled, reveal }
}
