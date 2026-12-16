import { useRef } from "react"

const DOUBLE_CLICK_MS = 400

export interface GestureMouseEvent {
  readonly x: number
}

export interface SidebarResizeGesture {
  readonly onGripDown: (event: GestureMouseEvent) => void
  readonly onPaneDrag: (event: GestureMouseEvent) => void
  readonly onPaneRelease: () => void
}

export function useSidebarResizeGesture(opts: {
  readonly width: number
  readonly onResize: (width: number) => void
  readonly onRelease?: (width: number) => void
  readonly onReset: () => void
}): SidebarResizeGesture {
  const armed = useRef<{ x: number; width: number; moved: boolean; at: number } | null>(null)
  const lastRelease = useRef(0)
  return {
    onGripDown: (event) => {
      armed.current = { x: event.x, width: opts.width, moved: false, at: opts.width }
    },
    onPaneDrag: (event) => {
      const from = armed.current
      if (from == null) return
      const delta = event.x - from.x
      if (delta === 0) return
      from.moved = true
      from.at = from.width + delta
      opts.onResize(from.at)
    },
    onPaneRelease: () => {
      const from = armed.current
      if (from == null) return
      armed.current = null
      if (from.moved) {
        lastRelease.current = 0
        opts.onRelease?.(from.at)
        return
      }
      const now = Date.now()
      if (now - lastRelease.current < DOUBLE_CLICK_MS) {
        lastRelease.current = 0
        opts.onReset()
        return
      }
      lastRelease.current = now
    },
  }
}
