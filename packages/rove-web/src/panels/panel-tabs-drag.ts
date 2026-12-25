import type { DndContextProps } from "@dnd-kit/core"
import { reducedMotion } from "@sma1lboy/rove-ui/motion.tsx"
import { type RefObject, useLayoutEffect, useRef, useState } from "react"
import { POINTER_DRAG, type PointerHit, edgeScrollX, hitOf, releaseOf, usePointerDrag } from "../lib/drag-pointer.ts"
import { type Slot, moveTo, slideOffsets, slotAt } from "../lib/slide-order.ts"

export interface TabPlace {
  readonly lifted: boolean
  readonly at: (dragged: number) => number
}

export function useTabDrag(
  strip: RefObject<HTMLElement | null>,
  ids: readonly string[],
  gap: number,
  onMove: (id: string, to: number) => void,
) {
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null)
  const slots = useRef<readonly Slot[]>([])
  const letGo = useRef<{ id: string; left: number } | null>(null)
  const sensors = usePointerDrag()
  const offsets = drag ? slideOffsets(ids, moveTo(ids, drag.id, drag.to), slots.current) : new Map<string, number>()
  const inStrip = (el: HTMLElement, x: number) => x - el.getBoundingClientRect().left + el.scrollLeft
  const tabEl = (id: string) => strip.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(id)}"]`)
  const slotUnder = (hit: PointerHit | null): number | null => {
    const el = strip.current
    return hit && el ? slotAt(slots.current, inStrip(el, hit.x)) : null
  }
  const settle = () => {
    const el = drag && tabEl(drag.id)
    if (el) letGo.current = { id: drag.id, left: el.getBoundingClientRect().left }
    setDrag(null)
  }
  useLayoutEffect(() => {
    const from = letGo.current
    if (drag || !from) return
    letGo.current = null
    const el = tabEl(from.id)
    const dx = el ? from.left - el.getBoundingClientRect().left : 0
    if (dx && !reducedMotion()) el?.animate([{ translate: `${dx}px` }, {}], { duration: 120, easing: "ease-out" })
  })
  const context: DndContextProps = {
    sensors,
    ...POINTER_DRAG,
    autoScroll: edgeScrollX(strip.current),
    onDragStart: (e) => {
      const el = strip.current
      if (!el) return
      slots.current = [...el.querySelectorAll("[data-tab]")].map((tab) => {
        const box = tab.getBoundingClientRect()
        return { start: inStrip(el, box.left), size: box.width + gap }
      })
      const id = String(e.active.id)
      setDrag({ id, to: ids.indexOf(id) })
    },
    onDragMove: (e) => {
      const to = slotUnder(hitOf(e))
      if (drag && to !== null && to !== drag.to) setDrag({ id: drag.id, to })
    },
    onDragEnd: (e) => {
      if (drag) onMove(drag.id, slotUnder(releaseOf(e)) ?? drag.to)
      settle()
    },
    onDragCancel: settle,
  }
  const place = (id: string): TabPlace => {
    const own = slots.current[ids.indexOf(id)]
    const first = slots.current[0]
    const last = slots.current.at(-1)
    if (drag?.id !== id || !own || !first || !last) return { lifted: false, at: () => offsets.get(id) ?? 0 }
    const right = last.start + last.size - own.start - own.size
    return { lifted: true, at: (dx) => Math.min(right, Math.max(first.start - own.start, dx)) }
  }
  return { active: drag !== null, context, place, cancel: () => setDrag(null) }
}
