import { bindDrag } from "@ui-sdk/core"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { haptic } from "./haptic"

export const EDGE_PX = 24
const SLOP_PX = 16
const COMMIT_PX = 120

const TONE = {
  accent: "bg-primary text-primary-foreground",
  danger: "bg-destructive text-background",
  neutral: "bg-border-strong text-foreground",
} as const

const GROUND = { surface: "bg-panel", paper: "bg-background" } as const

export interface SwipeAction {
  readonly label: string
  readonly tone: keyof typeof TONE
  readonly run: () => void
}

export function SwipeRow(props: {
  left?: SwipeAction
  right?: SwipeAction
  ground?: keyof typeof GROUND
  keys?: boolean
  peek?: number
  children: ReactNode
}) {
  const rest = props.peek ?? 0
  const [dx, setDx] = useState(rest)
  const stop = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stop.current?.(), [])
  const action = dx < 0 ? props.left : dx > 0 ? props.right : undefined
  const clamp = (x: number) =>
    Math.max(props.left ? -window.innerWidth : 0, Math.min(props.right ? window.innerWidth : 0, x))
  return (
    <div
      className="relative overflow-hidden touch-pan-y"
      data-swipes-right={props.right ? "" : undefined}
      onKeyDown={
        props.keys
          ? (e) => {
              if (!e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return
              const run = e.key === "ArrowLeft" ? props.left : e.key === "ArrowRight" ? props.right : undefined
              if (!run) return
              e.preventDefault()
              run.run()
            }
          : undefined
      }
      onPointerDown={(e) => {
        if (e.pointerType !== "touch" || !e.isPrimary || e.clientX <= EDGE_PX) return
        const from = { x: e.clientX, y: e.clientY }
        let last = 0
        stop.current?.()
        stop.current = bindDrag(e.currentTarget, e.nativeEvent, {
          threshold: SLOP_PX,
          onStart: (at) => {
            if (Math.abs(at.clientX - from.x) <= 2 * Math.abs(at.clientY - from.y)) return false
            from.x = at.clientX
          },
          onMove: (at) => {
            last = clamp(Math.round(at.x - from.x))
            setDx(last)
          },
          onEnd: (_, canceled) => {
            stop.current = undefined
            const run = last < 0 ? props.left : last > 0 ? props.right : undefined
            if (!canceled && run && Math.abs(last) >= COMMIT_PX) {
              haptic("medium")
              run.run()
            }
            setDx(rest)
          },
        })
      }}
    >
      {action && (
        <div
          aria-hidden="true"
          className={`absolute inset-y-0 flex items-center overflow-hidden px-5 font-sans text-body font-semibold whitespace-nowrap ${dx < 0 ? "right-0 justify-end" : "left-0 justify-start"} ${TONE[action.tone]}`}
          style={{ width: Math.abs(dx) }}
        >
          <span
            className={`transition-[scale,opacity] duration-120 ease-snap motion-reduce:transition-none ${dx < 0 ? "origin-right" : "origin-left"} ${Math.abs(dx) < COMMIT_PX ? "scale-90 opacity-70" : ""}`}
          >
            {action.label}
          </span>
        </div>
      )}
      <div
        className={`relative ${dx === 0 ? "transition-transform duration-180 ease-snap motion-reduce:transition-none" : `${GROUND[props.ground ?? "surface"]} will-change-transform`}`}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
      >
        {props.children}
      </div>
    </div>
  )
}
