import { useLayoutEffect, useRef } from "react"

let onOpened: ((root: Element | null) => void) | null = null
let onClosing: () => void = () => {}
let instant: () => boolean = () => false

export function setLayerHooks(hooks: {
  opened: ((root: Element | null) => void) | null
  closing: () => void
  instant: () => boolean
}): void {
  onOpened = hooks.opened
  onClosing = hooks.closing
  instant = hooks.instant
}

export function layerClosing(): void {
  onClosing()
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
