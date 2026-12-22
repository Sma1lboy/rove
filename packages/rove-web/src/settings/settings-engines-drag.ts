import type { DndContextProps } from "@dnd-kit/core"
import type { CSSProperties } from "react"
import { useRef, useState } from "react"
import { POINTER_DRAG, edgeScroll, hitOf, useMouseDrag } from "../lib/drag-pointer.ts"
import { type Slot, moveTo, slideOffsets, slotAt } from "../lib/slide-order.ts"

export function useEngineDrag(ids: readonly string[], onStart: () => void, onMove: (next: readonly string[]) => void) {
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null)
  const slots = useRef<readonly Slot[]>([])
  const listEl = useRef<HTMLElement | null>(null)
  const sensors = useMouseDrag()
  const preview = drag ? moveTo(ids, drag.id, drag.to) : ids
  const offsets = drag ? slideOffsets(ids, preview, slots.current) : new Map<string, number>()
  const context: DndContextProps = {
    sensors,
    ...POINTER_DRAG,
    autoScroll: edgeScroll(null),
    onDragStart: (e) => {
      const list = listEl.current
      const id = String(e.active.id)
      if (!list) return
      let top = 0
      slots.current = [...list.querySelectorAll<HTMLElement>("[data-engine]")].map((el) => {
        const detail = el.querySelector<HTMLElement>("[data-engine-detail]")
        const slot = { start: top, size: el.offsetHeight - (detail?.offsetHeight ?? 0) }
        top += slot.size
        return slot
      })
      onStart()
      setDrag({ id, to: ids.indexOf(id) })
    },
    onDragMove: (e) => {
      const hit = hitOf(e)
      const list = listEl.current
      if (!drag || !hit?.target || !list?.contains(hit.target)) return
      const to = slotAt(slots.current, hit.y - list.getBoundingClientRect().top)
      if (to !== drag.to) setDrag({ id: drag.id, to })
    },
    onDragEnd: (e) => {
      const hit = hitOf(e)
      if (drag && hit?.target && listEl.current?.contains(hit.target) && drag.to !== ids.indexOf(drag.id))
        onMove(preview)
      setDrag(null)
    },
    onDragCancel: () => setDrag(null),
  }
  const list = {
    "data-engine-list": "",
    ref: (el: HTMLElement | null) => {
      listEl.current = el
    },
  }
  const place = (id: string): { lifted: boolean; style?: CSSProperties } => {
    const dy = offsets.get(id)
    return { lifted: drag?.id === id, ...(dy ? { style: { transform: `translateY(${dy}px)` } } : {}) }
  }
  return { active: drag !== null, context, list, place }
}
