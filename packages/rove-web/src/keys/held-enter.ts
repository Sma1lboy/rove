import { useLayoutEffect, useState } from "react"

export function useHeldEnter<How = void>(
  typed: string,
  waiting: boolean,
  act: (how: How, held: boolean) => void,
): (how: How) => void {
  const [held, setHeld] = useState<{ readonly typed: string; readonly how: How } | null>(null)
  if (held && held.typed !== typed) setHeld(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, when the results of the typed text are here
  useLayoutEffect(() => {
    if (!held || held.typed !== typed || waiting) return
    setHeld(null)
    act(held.how, true)
  }, [held, typed, waiting])
  return (how) => (waiting ? setHeld({ typed, how }) : act(how, false))
}
