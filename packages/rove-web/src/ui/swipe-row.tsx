import { type ReactNode, useRef, useState } from "react"
import { haptic } from "./haptic.ts"

const EDGE_PX = 24
const SLOP_PX = 16
const COMMIT_PX = 120

const TONE = {
  accent: "bg-primary text-primary-foreground",
  danger: "bg-destructive text-background",
  neutral: "bg-border-strong text-foreground",
} as const

const GROUND = { surface: "bg-card", paper: "bg-background" } as const

export interface SwipeAction {
  readonly label: string
  readonly tone: keyof typeof TONE
  readonly run: () => void
}

export function SwipeRow(props: {
  left?: SwipeAction
  right?: SwipeAction
  ground?: keyof typeof GROUND
  children: ReactNode
}) {
  const [dx, setDx] = useState(0)
  const drag = useRef<{ x: number; y: number; on: boolean } | null>(null)
  const swallow = useRef(false)
  const action = dx < 0 ? props.left : dx > 0 ? props.right : undefined
  const clamp = (x: number) =>
    Math.max(props.left ? -window.innerWidth : 0, Math.min(props.right ? window.innerWidth : 0, x))
  return (
    <div
      className="relative overflow-hidden touch-pan-y"
      onTouchStart={(e) => {
        const touch = e.touches[0]
        drag.current =
          touch && e.touches.length === 1 && touch.clientX > EDGE_PX
            ? { x: touch.clientX, y: touch.clientY, on: false }
            : null
      }}
      onTouchMove={(e) => {
        const start = drag.current
        const touch = e.touches[0]
        if (!start || !touch) return
        const x = touch.clientX - start.x
        if (!start.on) {
          const y = touch.clientY - start.y
          if (Math.hypot(x, y) < SLOP_PX) return
          if (Math.abs(x) <= 2 * Math.abs(y)) {
            drag.current = null
            return
          }
          start.on = true
          start.x = touch.clientX
        }
        setDx(clamp(Math.round(touch.clientX - start.x)))
      }}
      onTouchEnd={() => {
        const was = drag.current
        drag.current = null
        if (!was?.on) return
        swallow.current = true
        if (action && Math.abs(dx) >= COMMIT_PX) {
          haptic("medium")
          action.run()
        }
        setDx(0)
      }}
      onTouchCancel={() => {
        drag.current = null
        setDx(0)
      }}
      onClickCapture={(e) => {
        if (!swallow.current) return
        swallow.current = false
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {action && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 flex items-center px-5 font-sans text-body font-semibold ${dx < 0 ? "justify-end" : "justify-start"} ${TONE[action.tone]}`}
        >
          {action.label}
        </div>
      )}
      <div
        className={`relative ${dx === 0 ? "transition-transform duration-200 ease-snap motion-reduce:transition-none" : `${GROUND[props.ground ?? "surface"]} will-change-transform`}`}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
      >
        {props.children}
      </div>
    </div>
  )
}
