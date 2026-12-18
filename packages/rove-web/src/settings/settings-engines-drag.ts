import type { CSSProperties, DragEvent, HTMLAttributes } from "react"
import { useRef, useState } from "react"
import { whenDragEnds } from "../lib/drag-end.ts"
import { noGhost } from "../rail/rail-drag.ts"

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
  const preview = drag ? moveTo(ids, drag.id, drag.to) : ids
  const offsets = drag ? slideOffsets(ids, preview, slots.current) : new Map<string, number>()
  const row = (id: string): Pick<HTMLAttributes<HTMLElement>, "draggable" | "onDragStart" | "onDragEnd"> => ({
    draggable: true,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      const list = e.currentTarget.closest("[data-engine-list]")
      if (!list) return
      e.dataTransfer.effectAllowed = "move"
      e.dataTransfer.setDragImage(noGhost(), 0, 0)
      e.dataTransfer.setData("text/plain", id)
      let top = 0
      slots.current = [...list.querySelectorAll<HTMLElement>("[data-engine]")].map((el) => {
        const detail = el.querySelector<HTMLElement>("[data-engine-detail]")
        const slot = { top, height: el.offsetHeight - (detail?.offsetHeight ?? 0) }
        top += slot.height
        return slot
      })
      onStart()
      setDrag({ id, to: ids.indexOf(id) })
      whenDragEnds(() => setDrag(null))
    },
  })
  const list = {
    "data-engine-list": "",
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!drag) return
      e.preventDefault()
      const y = e.clientY - e.currentTarget.getBoundingClientRect().top
      const hit = slots.current.findIndex((slot) => y < slot.top + slot.height)
      const to = hit < 0 ? slots.current.length - 1 : hit
      if (to !== drag.to) setDrag({ id: drag.id, to })
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (!drag) return
      e.preventDefault()
      if (drag.to !== ids.indexOf(drag.id)) onMove(preview)
      setDrag(null)
    },
  }
  const place = (id: string): { lifted: boolean; style?: CSSProperties } => {
    const dy = offsets.get(id)
    return { lifted: drag?.id === id, ...(dy ? { style: { transform: `translateY(${dy}px)` } } : {}) }
  }
  return { active: drag !== null, row, list, place }
}
