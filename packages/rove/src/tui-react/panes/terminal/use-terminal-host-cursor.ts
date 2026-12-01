import type { BoxRenderable } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { useEffect, useRef, useState } from "react"
import { imeAnchorController } from "../../../tui/lib/ime-anchor-output"
import type { ImeScreenAnchor } from "../../../tui/panes/terminal/ime-cursor"
import { ImeScreenAnchorRetention } from "../../../tui/panes/terminal/ime-cursor"
import type { CursorPos, TaskPty } from "../../../tui/panes/terminal/pty"

export interface UseTerminalHostCursorOpts {
  pty: TaskPty | null
  bodyEl: BoxRenderable | null
  bodyGeometry: { cols: number; rows: number } | null
  visibleImeCursor: CursorPos | null
  imeAnchorActive: boolean
  dims: { width: number; height: number }
  geomTick: number
}

export function useTerminalHostCursor(opts: UseTerminalHostCursorOpts): void {
  const { pty, bodyEl, bodyGeometry, visibleImeCursor, imeAnchorActive, dims, geomTick } = opts
  const renderer = useRenderer()
  const imeAnchorOwner = useRef(Symbol("terminal-ime-anchor")).current
  const [imeScreenAnchorRetention] = useState(() => new ImeScreenAnchorRetention())

  const lastResizeRef = useRef<{ pty: typeof pty; cols: number; rows: number } | null>(null)
  useEffect(() => {
    if (!pty || !bodyGeometry) return
    const { cols, rows } = bodyGeometry
    const last = lastResizeRef.current
    if (last?.pty === pty && last.cols === cols && last.rows === rows) return
    lastResizeRef.current = { pty, cols, rows }
    try {
      pty.resize(cols, rows)
    } catch {}
  }, [pty, bodyGeometry])

  useEffect(() => {
    void dims
    void geomTick
    if (!renderer) return
    if (!imeAnchorActive) {
      imeScreenAnchorRetention.update(null, null)
      if (imeAnchorController.release(imeAnchorOwner)) renderer.setCursorPosition(0, 0, false)
      return
    }
    let currentScreenAnchor: ImeScreenAnchor | null = null
    if (bodyEl && visibleImeCursor && bodyEl.width > 0) {
      currentScreenAnchor = {
        x: bodyEl.screenX + visibleImeCursor.x,
        y: bodyEl.screenY + visibleImeCursor.y,
      }
    }
    const retainedAnchor = imeScreenAnchorRetention.update(pty, currentScreenAnchor)
    if (retainedAnchor) {
      imeAnchorController.claim(imeAnchorOwner, retainedAnchor)
      renderer.setCursorPosition(retainedAnchor.x, retainedAnchor.y, false)
      return
    }
    imeAnchorController.claim(imeAnchorOwner, { x: 0, y: 0 })
    renderer.setCursorPosition(0, 0, false)
  }, [
    renderer,
    imeAnchorActive,
    bodyEl,
    visibleImeCursor,
    dims,
    geomTick,
    imeAnchorOwner,
    imeScreenAnchorRetention,
    pty,
  ])

  useEffect(() => {
    return () => {
      try {
        if (imeAnchorController.release(imeAnchorOwner)) renderer?.setCursorPosition(0, 0, false)
      } catch {}
    }
  }, [renderer, imeAnchorOwner])
}
