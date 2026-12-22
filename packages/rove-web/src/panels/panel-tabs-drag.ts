import type { DndContextProps } from "@dnd-kit/core"
import { type CSSProperties, type RefObject, useRef, useState } from "react"
import { POINTER_DRAG, edgeScrollX, hitOf, usePointerDrag } from "../lib/drag-pointer.ts"
import { type Slot, moveTo, slideOffsets, slotAt } from "../lib/slide-order.ts"

export function useTabDrag(
  strip: RefObject<HTMLElement | null>,
  ids: readonly string[],
  gap: number,
  onMove: (id: string, to: number) => void,
) {
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null)
  const slots = useRef<readonly Slot[]>([])
  const sensors = usePointerDrag()
  const offsets = drag ? slideOffsets(ids, moveTo(ids, drag.id, drag.to), slots.current) : new Map<string, number>()
  const inStrip = (el: HTMLElement, x: number) => x - el.getBoundingClientRect().left + el.scrollLeft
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
      const hit = hitOf(e)
      const el = strip.current
      if (!drag || !hit || !el) return
      const to = slotAt(slots.current, inStrip(el, hit.x))
      if (to !== drag.to) setDrag({ id: drag.id, to })
    },
    onDragEnd: () => {
      if (drag) onMove(drag.id, drag.to)
      setDrag(null)
    },
    onDragCancel: () => setDrag(null),
  }
  const place = (id: string): { lifted: boolean; style?: CSSProperties } => {
    const dx = offsets.get(id)
    return { lifted: drag?.id === id, ...(dx ? { style: { transform: `translateX(${dx}px)` } } : {}) }
  }
  return { active: drag !== null, context, place, cancel: () => setDrag(null) }
}
