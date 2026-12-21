import type { ReadableState } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { useSyncExternalStore } from "react"

export function useAccessor<T>(state: ReadableState<T>): T {
  return useSyncExternalStore(state.subscribe, state.get, state.get)
}

const noSubscribe = () => () => {}

export function useAccessorWhile<T>(state: ReadableState<T>, live: boolean): T {
  return useSyncExternalStore(live ? state.subscribe : noSubscribe, state.get, state.get)
}
