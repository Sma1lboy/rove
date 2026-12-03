import { useCallback, useRef, useState } from "react"

export function sameEntries<K, V>(a: ReadonlyMap<K, V>, b: ReadonlyMap<K, V>): boolean {
  return a.size === b.size && [...a].every(([key, value]) => b.get(key) === value)
}

// Never calls setState for an equal value: even an eagerly bailed-out set leaves a lane behind that costs a commit on the next render.
export function useDedupedState<T>(
  initial: T | (() => T),
  equal: (a: T, b: T) => boolean = Object.is,
): [T, (next: T) => void] {
  const [value, setValue] = useState(initial)
  const last = useRef(value)
  const equalRef = useRef(equal)
  const set = useCallback((next: T) => {
    if (equalRef.current(next, last.current)) return
    last.current = next
    setValue(() => next)
  }, [])
  return [value, set]
}
