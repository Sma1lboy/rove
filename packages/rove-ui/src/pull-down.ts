import { type CSSProperties, type TouchEvent, type TransitionEvent, useRef, useState } from "react"
import { haptic } from "./haptic"
import { reducedMotion } from "./motion"

const FLICK_PX_PER_MS = 0.5
const LET_GO = 1 / 3
const DRAGGING = "transition-none"
const SETTLING = "transition-transform duration-180 ease-snap motion-reduce:transition-none"

function scrolledDown(from: EventTarget, panel: HTMLElement): boolean {
  for (let el = from instanceof HTMLElement ? from : null; el && el !== panel; el = el.parentElement)
    if (el.scrollTop > 0) return true
  return false
}

export function usePullDown(onGone: () => void, onLetGo?: () => void, stays?: () => boolean) {
  const drag = useRef<{ y: number; at: number } | null>(null)
  const moved = useRef(false)
  const [pull, setPull] = useState<{ by: number; held: boolean } | null>(null)
  const springBack = () => {
    drag.current = null
    setPull((now) => now && { by: 0, held: false })
  }
  const go = () => {
    onGone()
    setPull(reducedMotion() ? null : { by: 0, held: false })
  }
  const style: CSSProperties | undefined = pull ? { transform: `translateY(${pull.by}px)` } : undefined
  return {
    pulling: pull !== null,
    moved: moved.current,
    className: pull ? (pull.held ? DRAGGING : SETTLING) : "",
    style,
    bind: {
      onTransitionEnd: (e: TransitionEvent<HTMLElement>) => {
        if (e.target !== e.currentTarget || !pull || pull.held) return
        if (pull.by > 0) go()
        else setPull(null)
      },
      onTouchStart: (e: TouchEvent<HTMLElement>) => {
        if (e.touches.length > 1 || !(e.target instanceof Node && e.currentTarget.contains(e.target))) return
        const pressed = e.target
        const removed = () => {
          if (pressed instanceof Node && !pressed.isConnected) springBack()
        }
        pressed.addEventListener("touchend", removed, { once: true })
        pressed.addEventListener("touchcancel", removed, { once: true })
        const y = e.touches[0]?.clientY
        drag.current = y === undefined || scrolledDown(e.target, e.currentTarget) ? null : { y, at: e.timeStamp }
      },
      onTouchMove: (e: TouchEvent<HTMLElement>) => {
        const from = drag.current
        const y = e.touches[0]?.clientY
        if (!from || y === undefined) return
        if (pull && !pull.held) from.y = y - new DOMMatrix(getComputedStyle(e.currentTarget).transform).m42
        const by = y - from.y
        if (by > 0) {
          moved.current = true
          setPull({ by, held: true })
        } else if (pull) setPull(null)
      },
      onTouchEnd: (e: TouchEvent<HTMLElement>) => {
        const from = drag.current
        drag.current = null
        if (!from || !pull) return
        const height = e.currentTarget.offsetHeight
        const speed = pull.by / Math.max(e.timeStamp - from.at, 1)
        const gone = (pull.by > height * LET_GO || speed > FLICK_PX_PER_MS) && !stays?.()
        if (gone) haptic()
        if (reducedMotion() || pull.by >= height) return gone ? go() : setPull(null)
        if (gone) onLetGo?.()
        setPull({ by: gone ? height : 0, held: false })
      },
      onTouchCancel: springBack,
    },
  }
}
