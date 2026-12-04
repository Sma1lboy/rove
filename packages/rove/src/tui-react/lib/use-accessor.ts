import type { ReadableState } from "@sma1lboy/rove-core/lib/external-store.ts"
import { useCallback, useRef, useSyncExternalStore } from "react"

export function useAccessor<T>(state: ReadableState<T>): T {
  return useSyncExternalStore(state.subscribe, state.get, state.get)
}

const noSubscribe = () => () => {}

export function useAccessorWhile<T>(state: ReadableState<T>, live: boolean): T {
  return useSyncExternalStore(live ? state.subscribe : noSubscribe, state.get, state.get)
}

export function useAccessorEqual<T>(state: ReadableState<T>, equal: (a: T, b: T) => boolean): T {
  const kept = useRef<{ value: T } | null>(null)
  const get = useCallback(() => {
    const next = state.get()
    if (kept.current && (kept.current.value === next || equal(kept.current.value, next))) return kept.current.value
    kept.current = { value: next }
    return next
  }, [state, equal])
  return useSyncExternalStore(state.subscribe, get, get)
}
