import { bindDrag, dragThreshold } from "@ui-sdk/core"
import { type CSSProperties, type HTMLAttributes, useEffect, useRef } from "react"
import { cn } from "./cn"

const NUDGE_PX = 16
const LINE =
  "after:absolute after:bg-border-strong after:opacity-0 after:transition-opacity after:duration-120 after:content-[''] hover:after:opacity-100 active:after:bg-primary active:after:opacity-100 focus-visible:after:bg-ring focus-visible:after:opacity-100 motion-reduce:after:transition-none"

const EDGE = {
  left: "inset-y-0 left-[calc(-1*var(--grip-out))] w-[calc(--spacing(1.5)+var(--grip-out))] cursor-col-resize [--grip-out:3px] after:inset-y-0 after:left-(--grip-out) after:w-0.5 after:-translate-x-1/2",
  right:
    "inset-y-0 right-[calc(-1*var(--grip-out))] w-[calc(--spacing(1.5)+var(--grip-out))] cursor-col-resize [--grip-out:3px] after:inset-y-0 after:right-(--grip-out) after:w-0.5 after:translate-x-1/2",
  bottom:
    "inset-x-0 bottom-[calc(-1*var(--grip-out))] h-[calc(--spacing(1.5)+var(--grip-out))] cursor-row-resize [--grip-out:3px] after:inset-x-0 after:bottom-(--grip-out) after:h-0.5 after:translate-y-1/2",
  column:
    "cursor-col-resize after:inset-y-3 after:left-(--grip-line) after:w-0.5 after:-translate-x-1/2 after:rounded-full",
  row: "cursor-row-resize after:inset-x-3 after:top-(--grip-line) after:h-0.5 after:-translate-y-1/2 after:rounded-full",
} as const

const BEFORE_PX = 1
const AFTER_PX = 3

export function gapGrip(edge: "column" | "row", gap: { x: number; y: number; w: number; h: number }): CSSProperties {
  const across = (edge === "column" ? gap.w : gap.h) + BEFORE_PX + AFTER_PX
  const line = { "--grip-line": `${BEFORE_PX + (edge === "column" ? gap.w : gap.h) / 2}px` }
  return edge === "column"
    ? { ...line, left: gap.x - BEFORE_PX, top: gap.y, width: across, height: gap.h }
    : { ...line, left: gap.x, top: gap.y - BEFORE_PX, width: gap.w, height: across }
}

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
  const down = edge === "bottom" || edge === "row"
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
