/**
 * `useState` whose setter drops a value identical to the last one set. React
 * renders for a same-value set made right after a commit (its eager bailout
 * only applies once both fiber copies are idle), so a listener that replays
 * the current value on subscribe costs a whole commit without this.
 */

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
