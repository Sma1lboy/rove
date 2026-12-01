import { useCallback, useRef, useState } from "react"

export function useDedupedState<T>(initial: T | (() => T)): [T, (next: T) => void] {
  const [value, setValue] = useState(initial)
  const last = useRef(value)
  const set = useCallback((next: T) => {
    if (Object.is(next, last.current)) return
    last.current = next
    setValue(() => next)
  }, [])
  return [value, set]
}
