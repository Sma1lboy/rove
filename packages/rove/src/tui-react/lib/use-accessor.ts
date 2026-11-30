/** React adapter for the framework-free Orchestrator state interface. */

import type { ReadableState } from "@sma1lboy/rove-core/lib/external-store.ts"
import { useSyncExternalStore } from "react"

export function useAccessor<T>(state: ReadableState<T>): T {
  return useSyncExternalStore(state.subscribe, state.get, state.get)
}

const noSubscribe = () => () => {}

/** {@link useAccessor} whose changes re-render only while `live`; otherwise a render reads the current value. */
export function useAccessorWhile<T>(state: ReadableState<T>, live: boolean): T {
  return useSyncExternalStore(live ? state.subscribe : noSubscribe, state.get, state.get)
}
