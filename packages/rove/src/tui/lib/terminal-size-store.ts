export type TerminalSize = { readonly width: number; readonly height: number }

export interface ResizeSource {
  readonly width: number
  readonly height: number
  on(event: "resize", listener: () => void): unknown
  off(event: "resize", listener: () => void): unknown
}

type Store = { subscribe: (listener: () => void) => () => void; snapshot: () => TerminalSize }

const stores = new WeakMap<ResizeSource, Store>()

export function terminalSizeStore(source: ResizeSource): Store {
  const existing = stores.get(source)
  if (existing) return existing
  const listeners = new Set<() => void>()
  let size: TerminalSize = { width: source.width, height: source.height }
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const store: Store = {
    subscribe(listener) {
      listeners.add(listener)
      if (listeners.size === 1) source.on("resize", notify)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) source.off("resize", notify)
      }
    },
    snapshot() {
      if (size.width !== source.width || size.height !== source.height) {
        size = { width: source.width, height: source.height }
      }
      return size
    },
  }
  stores.set(source, store)
  return store
}
