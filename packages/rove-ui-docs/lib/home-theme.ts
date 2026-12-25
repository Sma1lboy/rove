import { ROVE, type Theme } from "@/lib/presets"
import { useSyncExternalStore } from "react"

let current: Theme = ROVE
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setHomeTheme(next: Theme) {
  current = next
  for (const listener of listeners) listener()
}

export function useHomeTheme(): Theme {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => ROVE,
  )
}
