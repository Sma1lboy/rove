import { useRenderer } from "@opentui/react"
import { useEffect } from "react"
import { type MouseDownHost, subscribeGlobalMouseDown } from "./global-mouse-down"
import { useLatest } from "./use-latest"

export function useGlobalMouseDown(enabled: boolean, handler: () => void): void {
  const renderer = useRenderer()
  const latest = useLatest(handler)
  useEffect(() => {
    const root = (renderer as { root?: MouseDownHost } | null | undefined)?.root
    if (!enabled || !root) return
    return subscribeGlobalMouseDown(root, () => latest.current())
  }, [enabled, renderer])
}
