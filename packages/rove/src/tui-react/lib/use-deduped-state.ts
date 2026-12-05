import { useCallback, useRef, useState } from "react"
import { useLatest } from "./use-latest"

export function sameEntries<K, V>(a: ReadonlyMap<K, V>, b: ReadonlyMap<K, V>): boolean {
  if (a.size !== b.size) return false
  for (const [key, value] of a) {
    if (!b.has(key) || !Object.is(b.get(key), value)) return false
  }
  return true
}

export function useDedupedState<T>(
  initial: T | (() => T),
  equal: (a: T, b: T) => boolean = Object.is,
): [T, (next: T) => void] {
  const [value, setValue] = useState(initial)
  const last = useRef(value)
  const equalRef = useLatest(equal)
  const set = useCallback((next: T) => {
    if (equalRef.current(next, last.current)) return
    last.current = next
    setValue(() => next)
  }, [])
  return [value, set]
}
