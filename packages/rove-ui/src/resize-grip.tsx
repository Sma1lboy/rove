import { bindDrag, dragThreshold } from "@ui-sdk/core"
import { type HTMLAttributes, useEffect, useRef } from "react"
import { cn } from "./cn"

const NUDGE_PX = 16
const LINE =
  "after:absolute after:inset-y-0 after:w-px after:bg-border-strong after:opacity-0 after:transition-opacity after:duration-120 hover:after:opacity-60 hover:after:delay-250 active:after:bg-primary active:after:opacity-100 active:after:delay-0 focus-visible:after:bg-ring focus-visible:after:opacity-100 focus-visible:after:delay-0 motion-reduce:after:transition-none"
const KNOB =
  "before:absolute before:top-1/2 before:h-9 before:w-1 before:-translate-y-1/2 before:rounded-control before:bg-border-strong before:opacity-0 before:transition-[opacity,height,background-color] before:duration-120 before:ease-snap hover:before:opacity-100 hover:before:delay-250 active:before:h-14 active:before:bg-primary active:before:opacity-100 active:before:delay-0 focus-visible:before:bg-ring focus-visible:before:opacity-100 focus-visible:before:delay-0 motion-reduce:before:transition-none"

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
        LINE,
        KNOB,
        edge === "right" ? "right-0 before:right-0.5 after:right-0" : "left-0 before:left-0.5 after:left-0",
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
