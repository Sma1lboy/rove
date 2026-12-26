import type { Store } from "../../store.ts"

export interface LayerHost {
  readonly active: () => boolean
  readonly depthNow: () => number
  readonly historyDepth: () => number
  readonly push: () => void
  readonly reuse: () => void
  readonly finish: (exclude?: Element | null) => void
}

let host: LayerHost | null = null
const pendingOverlays = new Set<object>()
let overlayPendingAt = 0
let prePushed = 0
let suppressed = 0
let ahead = 0
let uaBack = false

export function installLayers(next: LayerHost | null): void {
  host = next
  if (!next) {
    pendingOverlays.clear()
    prePushed = 0
  }
}

export function layerDepth(): number {
  return host?.active() ? host.depthNow() : 0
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

function count(layers: 1 | -1): void {
  if (ahead === 0)
    queueMicrotask(() => {
      ahead = 0
    })
  ahead += layers
}

export function overlayClosing(): void {
  if (host?.active() && suppressed === 0) count(-1)
}

function enter(active: LayerHost, exclude: Element | null = null, shown = 0): void {
  const needed = active.depthNow() - shown + ahead + prePushed + pendingOverlays.size
  count(1)
  if (active.historyDepth() > needed) active.reuse()
  else {
    active.finish(exclude)
    active.push()
  }
}

export function beforeLayer(exclude?: Element | null): boolean {
  if (!host?.active() || suppressed > 0) return false
  enter(host, exclude)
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
  enter(host)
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
  enter(host, root, 1)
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
