import {
  type Collision,
  type CollisionDetection,
  type DndContextProps,
  MouseSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core"

export interface PointerHit {
  readonly target: Element | null
  readonly x: number
  readonly y: number
}

const POINTER = "pointer"

export const pointerHit: CollisionDetection = ({ pointerCoordinates: at }) =>
  at ? [{ id: POINTER, data: { target: document.elementFromPoint(at.x, at.y), x: at.x, y: at.y } }] : []

export const hitOf = (e: { readonly collisions: Collision[] | null }): PointerHit | null =>
  (e.collisions?.find((c) => c.id === POINTER)?.data as PointerHit | undefined) ?? null

const silent = () => undefined

export const POINTER_DRAG = {
  collisionDetection: pointerHit,
  autoScroll: false,
  accessibility: {
    announcements: { onDragStart: silent, onDragOver: silent, onDragEnd: silent, onDragCancel: silent },
    restoreFocus: false,
  },
} satisfies DndContextProps

const claimEscape = (e: KeyboardEvent) => {
  if (e.key === "Escape") e.preventDefault()
}

class HeldMouseSensor extends MouseSensor {
  constructor(props: ConstructorParameters<typeof MouseSensor>[0]) {
    const release = () => window.removeEventListener("keydown", claimEscape, true)
    super({
      ...props,
      onEnd: () => {
        release()
        props.onEnd()
      },
      onCancel: () => {
        release()
        props.onCancel()
      },
    })
    window.addEventListener("keydown", claimEscape, true)
  }
}

export const useMouseDrag = () => useSensors(useSensor(HeldMouseSensor, { activationConstraint: { distance: 4 } }))
