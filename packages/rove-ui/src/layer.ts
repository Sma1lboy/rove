import { useLayoutEffect, useRef } from "react"

let onOpened: ((root: Element | null) => void) | null = null
let instant: () => boolean = () => false

export function setLayerHooks(hooks: {
  opened: ((root: Element | null) => void) | null
  instant: () => boolean
}): void {
  onOpened = hooks.opened
  instant = hooks.instant
}

export function layerInstantBack(): boolean {
  return instant()
}

export function useOverlayLayer(ref: { readonly current: Element | null }, active = true): void {
  const shown = useRef(false)
  useLayoutEffect(() => {
    if (!active) {
      shown.current = false
      return
    }
    if (shown.current) return
    shown.current = true
    onOpened?.(ref.current)
  }, [active, ref])
}
