import type { ScrollBoxRenderable } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { useCallback, useEffect, useState } from "react"
import { rowWindowRange } from "./row-window-range"

export interface RowWindow {
  readonly start: number
  readonly end: number
  readonly sample: () => void
}

export function useRowWindow(opts: {
  readonly scrollEl: ScrollBoxRenderable | null
  readonly rowCount: number
}): RowWindow {
  const { scrollEl, rowCount } = opts
  const renderer = useRenderer()
  const [view, setView] = useState<{ top: number; height: number }>({ top: 0, height: 0 })

  const sample = useCallback((): void => {
    if (!scrollEl || scrollEl.isDestroyed) return
    const top = scrollEl.scrollTop
    const height = scrollEl.viewport.height
    setView((cur) => (cur.top === top && cur.height === height ? cur : { top, height }))
  }, [scrollEl])

  useEffect(() => {
    if (!renderer) return
    sample()
    renderer.on("frame", sample)
    return () => {
      renderer.off("frame", sample)
    }
  }, [renderer, sample])

  const { start, end } = rowWindowRange(view.top, view.height, rowCount)
  return { start, end, sample }
}
