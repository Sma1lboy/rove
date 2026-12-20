import type { DndContextProps } from "@dnd-kit/core"
import type { CSSProperties } from "react"
import { useRef, useState } from "react"
import { POINTER_DRAG, edgeScroll, hitOf, useMouseDrag } from "../lib/drag-pointer.ts"

interface Slot {
  readonly top: number
  readonly height: number
}

export function moveTo(ids: readonly string[], id: string, to: number): string[] {
  const rest = ids.filter((x) => x !== id)
  rest.splice(to, 0, id)
  return rest
}

export function slideOffsets(
  ids: readonly string[],
  preview: readonly string[],
  slots: readonly Slot[],
): Map<string, number> {
  const out = new Map<string, number>()
  let y = slots[0]?.top ?? 0
  for (const id of preview) {
    const at = slots[ids.indexOf(id)]
    if (!at) return new Map()
    if (y !== at.top) out.set(id, y - at.top)
    y += at.height
  }
  return out
}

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
        const slot = { top, height: el.offsetHeight - (detail?.offsetHeight ?? 0) }
        top += slot.height
        return slot
      })
      onStart()
      setDrag({ id, to: ids.indexOf(id) })
    },
    onDragMove: (e) => {
      const hit = hitOf(e)
      const list = listEl.current
      if (!drag || !hit?.target || !list?.contains(hit.target)) return
      const y = hit.y - list.getBoundingClientRect().top
      const at = slots.current.findIndex((slot) => y < slot.top + slot.height)
      const to = at < 0 ? slots.current.length - 1 : at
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
