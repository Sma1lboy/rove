import { bindDrag, dragThreshold } from "@ui-sdk/core"
import { type HTMLAttributes, useEffect, useRef } from "react"
import { cn } from "./cn"

const NUDGE_PX = 16
const LINE =
  "after:absolute after:bg-border-strong after:opacity-0 after:transition-opacity after:duration-120 hover:after:opacity-60 hover:after:delay-250 active:after:bg-primary active:after:opacity-100 active:after:delay-0 focus-visible:after:bg-ring focus-visible:after:opacity-100 focus-visible:after:delay-0 motion-reduce:after:transition-none"

const EDGE = {
  left: "inset-y-0 left-0 w-1.5 cursor-col-resize after:inset-y-0 after:left-0 after:w-px",
  right: "inset-y-0 right-0 w-1.5 cursor-col-resize after:inset-y-0 after:right-0 after:w-px",
  bottom: "inset-x-0 bottom-0 h-1.5 cursor-row-resize after:inset-x-0 after:bottom-0 after:h-px",
} as const

export function ResizeGrip({
  edge,
  onResizeStart,
  onResize,
  onResizeEnd,
  onNudge,
  className,
  onPointerDown,
  onMouseDown,
  onKeyDown,
  title,
  ...rest
}: {
  edge: keyof typeof EDGE
  onResizeStart?: () => void
  onResize?: (moved: number) => void
  onResizeEnd?: (how: "drop" | "cancel" | "press") => void
  onNudge?: (moved: number) => void
} & HTMLAttributes<HTMLDivElement>) {
  const down = edge === "bottom"
  const stop = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stop.current?.(), [])
  return (
    <div
      data-grip=""
      role={onNudge ? "separator" : undefined}
      aria-orientation={onNudge ? (down ? "horizontal" : "vertical") : undefined}
      aria-label={onNudge ? title : undefined}
      tabIndex={onNudge ? 0 : undefined}
      title={title}
      className={cn("absolute z-5 touch-none outline-none", LINE, EDGE[edge], className)}
      onPointerDown={(e) => {
        onPointerDown?.(e)
        if (!onResize || e.button !== 0 || e.defaultPrevented) return
        const from = down ? e.clientY : e.clientX
        let moved = false
        e.currentTarget.setPointerCapture?.(e.pointerId)
        stop.current?.()
        stop.current = bindDrag(e.currentTarget, e.nativeEvent, {
          threshold: dragThreshold,
          cancelOnEscape: true,
          onStart: () => {
            moved = true
            onResizeStart?.()
          },
          onMove: (at) => onResize((down ? at.y : at.x) - from),
          onEnd: (_, canceled) => {
            stop.current = undefined
            onResizeEnd?.(canceled ? "cancel" : moved ? "drop" : "press")
          },
        })
      }}
      onMouseDown={(e) => {
        onMouseDown?.(e)
        if (onNudge) e.preventDefault()
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (!onNudge || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
        if (e.key !== "Tab" && e.key !== "Escape") e.stopPropagation()
        const dir =
          e.key === (down ? "ArrowUp" : "ArrowLeft") ? -1 : e.key === (down ? "ArrowDown" : "ArrowRight") ? 1 : 0
        if (!dir) return
        e.preventDefault()
        onNudge(dir * NUDGE_PX * (e.shiftKey ? 4 : 1))
      }}
      {...rest}
    />
  )
}
