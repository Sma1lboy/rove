import { bindDrag, dragThreshold } from "@ui-sdk/core"
import { type HTMLAttributes, useEffect, useRef } from "react"
import { cn } from "./cn"

const NUDGE_PX = 16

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
  edge: "left" | "right"
  onResizeStart?: () => void
  onResize?: (dx: number) => void
  onResizeEnd?: (how: "drop" | "cancel" | "press") => void
  onNudge?: (dx: number) => void
} & HTMLAttributes<HTMLDivElement>) {
  const stop = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stop.current?.(), [])
  return (
    <div
      data-grip=""
      role={onNudge ? "separator" : undefined}
      aria-orientation={onNudge ? "vertical" : undefined}
      aria-label={onNudge ? title : undefined}
      tabIndex={onNudge ? 0 : undefined}
      title={title}
      className={cn(
        "absolute inset-y-0 z-5 w-1.5 cursor-col-resize touch-none outline-none",
        "after:absolute after:inset-y-0 after:w-0.5 after:bg-border-strong after:opacity-0 after:transition-opacity after:duration-120",
        "hover:after:opacity-100 hover:after:delay-250 active:after:bg-primary active:after:opacity-100 active:after:delay-0",
        "focus-visible:after:bg-ring focus-visible:after:opacity-100 focus-visible:after:delay-0",
        edge === "right" ? "right-0 after:right-0" : "left-0 after:left-0",
        className,
      )}
      onPointerDown={(e) => {
        onPointerDown?.(e)
        if (!onResize || e.button !== 0 || e.defaultPrevented) return
        const x = e.clientX
        let moved = false
        stop.current?.()
        stop.current = bindDrag(e.currentTarget, e.nativeEvent, {
          threshold: dragThreshold,
          cancelOnEscape: true,
          onStart: () => {
            moved = true
            onResizeStart?.()
          },
          onMove: (at) => onResize(at.x - x),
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
        // A focused grip keeps plain keys from the list around it, so Enter or j there opens nothing behind it.
        if (e.key !== "Tab" && e.key !== "Escape") e.stopPropagation()
        const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0
        if (!dir) return
        e.preventDefault()
        onNudge(dir * NUDGE_PX * (e.shiftKey ? 4 : 1))
      }}
      {...rest}
    />
  )
}
