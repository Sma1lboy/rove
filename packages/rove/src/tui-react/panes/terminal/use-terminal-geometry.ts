import type { BoxRenderable } from "@opentui/core"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTerminalSize } from "../../lib/use-terminal-size"

export interface UseTerminalGeometryResult {
  bodyEl: BoxRenderable | null
  setBodyEl: (el: BoxRenderable | null) => void
  bodyRows: number
  bodyGeometry: { cols: number; rows: number } | null
  bumpGeomTick: () => void
  dims: { width: number; height: number }
  geomTick: number
}

export function useTerminalGeometry(): UseTerminalGeometryResult {
  const [bodyEl, setBodyElState] = useState<BoxRenderable | null>(null)
  const bodyElRef = useRef<BoxRenderable | null>(null)
  const [bodyRows, setBodyRows] = useState(4)
  const [bodyGeometry, setBodyGeometry] = useState<{ cols: number; rows: number } | null>(null)
  const dims = useTerminalSize()

  const shownElRef = useRef<BoxRenderable | null>(null)
  const setBodyEl = useCallback((el: BoxRenderable | null): void => {
    bodyElRef.current = el
    if (el) {
      if (el === shownElRef.current) return
      shownElRef.current = el
      setBodyElState(el)
      return
    }
    queueMicrotask(() => {
      if (bodyElRef.current || !shownElRef.current) return
      shownElRef.current = null
      setBodyElState(null)
    })
  }, [])

  const measure = useCallback((el: BoxRenderable): void => {
    if (el.width <= 0 || el.height <= 0) return
    const cols = Math.max(20, el.width)
    const rows = Math.max(4, el.height)
    setBodyRows(rows)
    setBodyGeometry((cur) => (cur && cur.cols === cols && cur.rows === rows ? cur : { cols, rows }))
  }, [])

  const [geomTick, setGeomTick] = useState(0)
  const bumpGeomTick = useCallback((): void => {
    setGeomTick((n) => (n + 1) & 0xff)
    if (bodyElRef.current) measure(bodyElRef.current)
  }, [measure])

  useEffect(() => {
    void dims
    void geomTick
    if (bodyEl) measure(bodyEl)
  }, [bodyEl, dims, geomTick, measure])

  return { bodyEl, setBodyEl, bodyRows, bodyGeometry, bumpGeomTick, dims, geomTick }
}
