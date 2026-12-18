import type { PointerEvent } from "react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

const SLIDE = { duration: 180, easing: "cubic-bezier(0.16, 1, 0.3, 1)" } as const

export function freezeRowOrder<T extends { readonly id: string }>(
  liveRows: readonly T[],
  frozenIds: readonly string[] | null,
): readonly T[] {
  if (!frozenIds || frozenIds.length === 0) return liveRows
  const byId = new Map(liveRows.map((row) => [row.id, row]))
  const seen = new Set<string>()
  const out: T[] = []
  for (const id of frozenIds) {
    const row = byId.get(id)
    if (!row) continue
    seen.add(id)
    out.push(row)
  }
  for (const row of liveRows) {
    if (!seen.has(row.id)) out.push(row)
  }
  return out
}

export function useHoverFreeze<T extends { readonly id: string }>(
  liveRows: readonly T[],
  opts: { readonly enabled: boolean; readonly resetKey: string },
): {
  readonly rows: readonly T[]
  readonly release: () => void
  readonly bind: {
    readonly onPointerEnter: (e: PointerEvent) => void
    readonly onPointerLeave: (e: PointerEvent) => void
  }
} {
  const [frozen, setFrozen] = useState<{ readonly resetKey: string; readonly ids: readonly string[] } | null>(null)
  const hovering = useRef(false)
  const rowsRef = useRef(liveRows)
  rowsRef.current = liveRows
  const resetRef = useRef(opts.resetKey)
  resetRef.current = opts.resetKey
  const enabledRef = useRef(opts.enabled)
  enabledRef.current = opts.enabled

  useEffect(() => {
    if (!opts.enabled) {
      hovering.current = false
      setFrozen(null)
      return
    }
    if (hovering.current) {
      setFrozen({ resetKey: opts.resetKey, ids: rowsRef.current.map((row) => row.id) })
    }
  }, [opts.enabled, opts.resetKey])

  const release = useCallback(() => {
    hovering.current = false
    setFrozen(null)
  }, [])

  const onPointerEnter = useCallback((e: PointerEvent) => {
    if (!enabledRef.current || e.pointerType !== "mouse") return
    hovering.current = true
    setFrozen({ resetKey: resetRef.current, ids: rowsRef.current.map((row) => row.id) })
  }, [])

  const onPointerLeave = useCallback((e: PointerEvent) => {
    if (e.pointerType !== "mouse" && !hovering.current) return
    hovering.current = false
    setFrozen(null)
  }, [])

  const activeIds = opts.enabled && frozen && frozen.resetKey === opts.resetKey ? frozen.ids : null
  const rows = useMemo(() => freezeRowOrder(liveRows, activeIds), [liveRows, activeIds])
  const bind = useMemo(() => ({ onPointerEnter, onPointerLeave }), [onPointerEnter, onPointerLeave])
  return { rows, release, bind }
}

export function useRowSlide(orderKey: string, hold: boolean): void {
  const last = useRef<{ orderKey: string; tops: Map<string, number> } | null>(null)
  const holdRef = useRef(hold)
  holdRef.current = hold
  useLayoutEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>("[data-rail-body] > [data-row]")]
    const tops = new Map(els.map((el) => [el.dataset.row ?? "", el.offsetTop]))
    const before = last.current
    last.current = { orderKey, tops }
    if (!before || before.orderKey === orderKey || before.tops.size === 0 || holdRef.current) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    for (const el of els) {
      const was = before.tops.get(el.dataset.row ?? "")
      if (was === undefined) el.animate([{ opacity: 0 }, { opacity: 1 }], SLIDE)
      else if (was !== el.offsetTop) {
        el.animate([{ transform: `translateY(${was - el.offsetTop}px)` }, { transform: "none" }], SLIDE)
      }
    }
  }, [orderKey])
}
