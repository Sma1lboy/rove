import type { BoxRenderable } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { useCallback, useEffect, useRef, useState } from "react"
import { imeAnchorController } from "../../../tui/lib/ime-anchor-output"
import type { ImeScreenAnchor } from "../../../tui/panes/terminal/ime-cursor"
import { ImeScreenAnchorRetention } from "../../../tui/panes/terminal/ime-cursor"
import type { CursorPos, TaskPty } from "../../../tui/panes/terminal/pty"
import { useLatest } from "../../lib/use-latest"

export interface UseTerminalHostCursorOpts {
  pty: TaskPty | null
  bodyEl: BoxRenderable | null
  bodyGeometry: { cols: number; rows: number } | null
  visibleImeCursor: CursorPos | null
  imeAnchorActive: boolean
  dims: { width: number; height: number }
  geomTick: number
}

export function useTerminalHostCursor(opts: UseTerminalHostCursorOpts): (visibleImeCursor: CursorPos | null) => void {
  const { pty, bodyEl, bodyGeometry, visibleImeCursor, imeAnchorActive, dims, geomTick } = opts
  const renderer = useRenderer()
  const imeAnchorOwner = useRef(Symbol("terminal-ime-anchor")).current
  const [imeScreenAnchorRetention] = useState(() => new ImeScreenAnchorRetention())
  const rendererRef = useLatest(renderer)
  const activeRef = useLatest(imeAnchorActive)
  const bodyElRef = useLatest(bodyEl)
  const ptyRef = useLatest(pty)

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

  const syncCursor = useCallback(
    (nextCursor: CursorPos | null): void => {
      const r = rendererRef.current
      if (!r) return
      if (!activeRef.current) {
        imeScreenAnchorRetention.update(null, null)
        if (imeAnchorController.release(imeAnchorOwner)) r.setCursorPosition(0, 0, false)
        return
      }
      const el = bodyElRef.current
      let currentScreenAnchor: ImeScreenAnchor | null = null
      if (el && nextCursor && el.width > 0) {
        currentScreenAnchor = {
          x: el.screenX + nextCursor.x,
          y: el.screenY + nextCursor.y,
        }
      }
      const retainedAnchor = imeScreenAnchorRetention.update(ptyRef.current, currentScreenAnchor)
      if (retainedAnchor) {
        imeAnchorController.claim(imeAnchorOwner, retainedAnchor)
        r.setCursorPosition(retainedAnchor.x, retainedAnchor.y, false)
        return
      }
      imeAnchorController.claim(imeAnchorOwner, { x: 0, y: 0 })
      r.setCursorPosition(0, 0, false)
    },
    [imeAnchorOwner, imeScreenAnchorRetention],
  )

  useEffect(() => {
    void dims
    void geomTick
    void imeAnchorActive
    void bodyEl
    void pty
    syncCursor(visibleImeCursor)
  }, [syncCursor, visibleImeCursor, imeAnchorActive, bodyEl, dims, geomTick, pty])

  useEffect(() => {
    return () => {
      try {
        if (imeAnchorController.release(imeAnchorOwner)) renderer?.setCursorPosition(0, 0, false)
      } catch {}
    }
  }, [renderer, imeAnchorOwner])

  return syncCursor
}
