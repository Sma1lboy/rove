import { bindDrag, dragThreshold } from "@ui-sdk/core"
import { type CSSProperties, type HTMLAttributes, useEffect, useRef } from "react"
import { cn } from "./cn"

const NUDGE_PX = 16
const LINE =
  "after:absolute after:rounded-full after:bg-border-strong after:opacity-0 after:transition-opacity after:duration-120 after:content-[''] hover:after:opacity-100 active:after:bg-primary active:after:opacity-100 focus-visible:after:bg-ring focus-visible:after:opacity-100 motion-reduce:after:transition-none"

const UPRIGHT =
  "w-[calc(var(--grip-in,6px)+var(--grip-gap,0px)+3px)] cursor-col-resize after:top-[var(--grip-top,0px)] after:bottom-[var(--grip-bottom,0px)] after:w-0.5"
const LEVEL =
  "h-[calc(var(--grip-in,6px)+var(--grip-gap,0px)+3px)] cursor-row-resize after:inset-x-[var(--grip-top,0px)] after:h-0.5"

const EDGE = {
  left: `inset-y-0 left-[calc(-3px-var(--grip-gap,0px))] ${UPRIGHT} after:left-[calc(2px+var(--grip-gap,0px)/2)]`,
  right: `inset-y-0 right-[calc(-3px-var(--grip-gap,0px))] ${UPRIGHT} after:right-[calc(2px+var(--grip-gap,0px)/2)]`,
  bottom: `inset-x-0 bottom-[calc(-3px-var(--grip-gap,0px))] ${LEVEL} after:bottom-[calc(2px+var(--grip-gap,0px)/2)]`,
  column: `${UPRIGHT} after:right-[calc(2px+var(--grip-gap,0px)/2)]`,
  row: `${LEVEL} after:bottom-[calc(2px+var(--grip-gap,0px)/2)]`,
} as const

const ENDS_PX = 12
const BORDER_PX = 1

const ends = (top = 0, bottom = 0) => ({
  "--grip-top": `${top + ENDS_PX}px`,
  "--grip-bottom": `${bottom + ENDS_PX}px`,
})

export const gapAfter = (px: number): CSSProperties =>
  ({ "--grip-gap": `${px}px`, "--grip-in": `${BORDER_PX}px`, ...ends() }) as CSSProperties

export function gapGrip(edge: "column" | "row", gap: { x: number; y: number; w: number; h: number }): CSSProperties {
  return edge === "column"
    ? { ...gapAfter(gap.w), left: gap.x - BORDER_PX, top: gap.y, height: gap.h }
    : { ...gapAfter(gap.h), left: gap.x, top: gap.y - BORDER_PX, width: gap.w }
}

function runBeside(grip: HTMLElement, beside: Element | null | undefined): void {
  const own = grip.getBoundingClientRect()
  const at = beside?.getBoundingClientRect()
  const line = at && ends(at.top - own.top, own.bottom - at.bottom)
  for (const name of ["--grip-top", "--grip-bottom"] as const)
    if (line) grip.style.setProperty(name, line[name])
    else grip.style.removeProperty(name)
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
  onPointerEnter,
  onFocus,
  beside,
  title,
  ...rest
}: {
  edge: keyof typeof EDGE
  onResizeStart?: () => void
  onResize?: (moved: number) => void
  onResizeEnd?: (how: "drop" | "cancel" | "press") => void
  onNudge?: (moved: number) => void
  beside?: (grip: HTMLElement) => Element | null | undefined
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
      onPointerEnter={(e) => {
        onPointerEnter?.(e)
        if (beside) runBeside(e.currentTarget, beside(e.currentTarget))
      }}
      onFocus={(e) => {
        onFocus?.(e)
        if (beside) runBeside(e.currentTarget, beside(e.currentTarget))
      }}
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
