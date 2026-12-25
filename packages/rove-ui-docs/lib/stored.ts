import { useSyncExternalStore } from "react"

export function stored<T extends string>(key: string, values: readonly [T, ...T[]]) {
  const listeners = new Set<() => void>()
  let now: T | undefined
  const read = () => {
    now ??= values.find((value) => value === localStorage.getItem(key)) ?? values[0]
    return now
  }
  const pick = (next: T) => {
    now = next
    localStorage.setItem(key, next)
    for (const listener of listeners) listener()
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  return () => [useSyncExternalStore(subscribe, read, () => values[0]), pick] as const
}
