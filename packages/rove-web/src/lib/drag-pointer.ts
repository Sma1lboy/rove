import {
  type Collision,
  type CollisionDetection,
  type DndContextProps,
  MouseSensor,
  TouchSensor,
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
  at ? [{ id: POINTER, data: { x: at.x, y: at.y } }] : []

export const pointAt = (x: number, y: number): PointerHit => ({ x, y, target: document.elementFromPoint(x, y) })

export const hitOf = (e: { readonly collisions: Collision[] | null }): PointerHit | null => {
  const at = e.collisions?.find((c) => c.id === POINTER)?.data as { x: number; y: number } | undefined
  return at ? pointAt(at.x, at.y) : null
}

let letGo: { readonly x: number; readonly y: number } | null = null

export const releaseOf = (e: { readonly collisions: Collision[] | null }): PointerHit | null =>
  letGo ? pointAt(letGo.x, letGo.y) : hitOf(e)

const noteRelease = (e: MouseEvent) => {
  letGo = { x: e.clientX, y: e.clientY }
}

const silent = () => undefined

export const POINTER_DRAG = {
  collisionDetection: pointerHit,
  accessibility: {
    announcements: { onDragStart: silent, onDragOver: silent, onDragEnd: silent, onDragCancel: silent },
    restoreFocus: false,
  },
} satisfies DndContextProps

const EDGE_PX = 40

export const edgeScroll = (scroller: Element | null | undefined): DndContextProps["autoScroll"] => ({
  threshold: { x: 0, y: Math.min(0.25, EDGE_PX / (scroller?.clientHeight || window.innerHeight)) },
  acceleration: 2,
  canScroll: (el: Element) => el !== document.scrollingElement,
})

export const edgeScrollX = (scroller: Element | null): DndContextProps["autoScroll"] => ({
  threshold: { x: Math.min(0.25, EDGE_PX / (scroller?.clientWidth || window.innerWidth)), y: 0 },
  acceleration: 2,
  canScroll: (el: Element) => el === scroller,
})

const claimEscape = (e: KeyboardEvent) => {
  if (e.key === "Escape") e.preventDefault()
}

class HeldMouseSensor extends MouseSensor {
  constructor(props: ConstructorParameters<typeof MouseSensor>[0]) {
    const release = () => {
      window.removeEventListener("keydown", claimEscape, true)
      window.removeEventListener("mouseup", noteRelease, true)
    }
    letGo = null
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
    window.addEventListener("mouseup", noteRelease, true)
  }
}

const MOUSE = { activationConstraint: { distance: 4 } }
const HOLD_BEFORE_MENU_MS = 200
const TOUCH = { activationConstraint: { delay: HOLD_BEFORE_MENU_MS, tolerance: 8 } }

export const useMouseDrag = () => useSensors(useSensor(HeldMouseSensor, MOUSE))

const noteLift = (e: TouchEvent) => {
  const at = e.changedTouches[0]
  if (at) letGo = { x: at.clientX, y: at.clientY }
}

class HeldTouchSensor extends TouchSensor {
  constructor(props: ConstructorParameters<typeof TouchSensor>[0]) {
    const release = () => window.removeEventListener("touchend", noteLift, true)
    letGo = null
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
    window.addEventListener("touchend", noteLift, true)
  }
}

export const usePointerDrag = () => useSensors(useSensor(HeldMouseSensor, MOUSE), useSensor(HeldTouchSensor, TOUCH))
