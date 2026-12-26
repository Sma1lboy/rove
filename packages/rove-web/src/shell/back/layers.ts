import type { Store } from "../../store.ts"

export interface LayerHost {
  readonly active: () => boolean
  readonly depthNow: () => number
  readonly historyDepth: () => number
  readonly push: () => void
  readonly finish: (exclude?: Element | null) => void
}

let host: LayerHost | null = null
const pendingOverlays = new Set<object>()
let overlayPendingAt = 0
let prePushed = 0
let suppressed = 0
let uaBack = false

export function installLayers(next: LayerHost | null): void {
  host = next
  if (!next) {
    pendingOverlays.clear()
    prePushed = 0
  }
}

export function layersActive(): boolean {
  return host?.active() === true
}

export function layerDepth(): number {
  return host?.active() ? host.depthNow() : 0
}

export function historyDepth(): number {
  return host?.active() ? host.historyDepth() : 0
}

export function layersSuppressed(): boolean {
  return suppressed > 0
}

export function withoutLayerPush(run: () => void): void {
  suppressed++
  try {
    run()
  } finally {
    suppressed--
  }
}

export function beforeLayer(exclude?: Element | null): boolean {
  if (!host?.active() || suppressed > 0) return false
  host.finish(exclude)
  host.push()
  return true
}

export function beginLayer(): boolean {
  if (!beforeLayer()) return false
  prePushed++
  return true
}

export function hasPrePushed(): boolean {
  return prePushed > 0
}

export function takePrePushed(): boolean {
  if (prePushed <= 0) return false
  prePushed--
  return true
}

export function beginOverlay(owner: object): void {
  if (!host?.active() || suppressed > 0) return
  host.finish(null)
  host.push()
  pendingOverlays.add(owner)
  overlayPendingAt = performance.now()
}

export function clearPendingOverlays(): void {
  pendingOverlays.clear()
}

export function awaitingOverlay(): boolean {
  if (pendingOverlays.size === 0) return false
  if (performance.now() - overlayPendingAt < 5000) return true
  pendingOverlays.clear()
  return false
}

export function overlayOpened(root: Element | null): void {
  if (!host?.active() || suppressed > 0) return
  for (const owner of pendingOverlays) {
    pendingOverlays.delete(owner)
    return
  }
  if (root?.parentElement?.closest('[role="menu"],[role="listbox"],dialog[open]')) return
  host.finish(root)
  host.push()
}

export function watchOverlayStore<T>(store: Store<T>): Store<T> {
  const set = store.set.bind(store)
  store.set = (next) => {
    const prev = store.get()
    if (prev === null && next !== null) beginOverlay(store)
    else if (next === null) pendingOverlays.delete(store)
    set(next)
  }
  return store
}

export function setUABack(on: boolean): void {
  uaBack = on
}

export function uaBackActive(): boolean {
  return uaBack
}
